import { inject, Injectable, signal } from '@angular/core';
import { AngelService, PriceBar } from './angel.service';
import { AiSuggestion, atmStrike, candleScore, newsScore, nextExpiry, reportScore, suggestTrade } from './ai-gold';
import { DeskLock } from './desk-lock';
import { KotakService } from './kotak.service';
import { MarketService } from './market.service';
import { GoldMiniChain, GoldMiniContract, GoldNewsItem } from './models';
import { ReportService } from './report.service';

@Injectable({ providedIn: 'root' })
export class AiSuggestService {
  private readonly market = inject(MarketService);
  private readonly angel = inject(AngelService);
  private readonly kotak = inject(KotakService);
  private readonly report = inject(ReportService);
  private readonly desk = inject(DeskLock);
  private timer: number | null = null;
  private reading = false;

  readonly suggestion = signal<AiSuggestion | null>(null);
  readonly note = signal('Reading Gold Mini market and news for a suggested trade.');

  start(): void {
    if (this.timer != null) return;
    void this.refresh();
    this.timer = window.setInterval(() => void this.refresh(), 30000);
  }

  stop(): void {
    if (this.timer != null) window.clearInterval(this.timer);
    this.timer = null;
  }

  async refresh(): Promise<void> {
    if (this.reading) return;
    this.reading = true;
    try {
      const chain = await this.loadChain();
      const expiry = nextExpiry(chain.options);
      await this.watchChain(chain, expiry);
      const futurePrice = await this.waitFuture(chain.future);
      if (futurePrice == null) {
        this.suggestion.set(null);
        this.note.set('Suggested trade: Wait. Connect Angel One or Kotak Neo for a live Gold Mini strike.');
        return;
      }
      const strike = atmStrike(chain.options, expiry, futurePrice);
      const call = chain.options.find((option) => option.expiry === expiry && option.strike === strike && option.right === 'CE') ?? null;
      const put = chain.options.find((option) => option.expiry === expiry && option.strike === strike && option.right === 'PE') ?? null;
      let news: GoldNewsItem[] = [];
      try {
        news = await this.market.goldNews();
      } catch {
        news = [];
      }
      const bars = await this.loadBars(chain.future);
      const reportRows = await this.loadReport();
      const idea = suggestTrade({
        expiry,
        strike,
        call,
        put,
        news: newsScore(news),
        market: candleScore(bars),
        report: reportScore(reportRows),
        apps: []
      });
      this.suggestion.set(idea);
      this.note.set(this.line(idea));
    } catch {
      this.note.set('Suggested trade could not be read.');
    } finally {
      this.reading = false;
    }
  }

  private line(idea: AiSuggestion): string {
    if (idea.side === 'Wait' || idea.strike == null) {
      return `Suggested trade: Wait. ${idea.bias} Trade in ${idea.tradeIn}. Trade out ${idea.tradeOut}.`;
    }
    return `Suggested trade: ${idea.side} ${idea.strike.toLocaleString('en-IN')}. Trade in ${idea.tradeIn}. Trade out ${idea.tradeOut}.`;
  }

  private async loadChain(): Promise<GoldMiniChain> {
    if (this.kotak.connected()) {
      try {
        return await this.kotak.chain('GOLDM');
      } catch {
        // Angel catalog still has the Gold Mini chain.
      }
    }
    return this.market.goldMini();
  }

  private async watchChain(chain: GoldMiniChain, expiry: string): Promise<void> {
    if (this.desk.live()) return;
    const contracts = [chain.future, ...chain.options.filter((option) => option.expiry === expiry)].filter((item): item is GoldMiniContract => !!item);
    if (this.angel.connected()) this.angel.watch(contracts, contracts.map((item) => item.token));
    if (this.kotak.connected()) this.kotak.watch(contracts);
    await new Promise((resolve) => window.setTimeout(resolve, 800));
  }

  private async waitFuture(future: GoldMiniContract | null): Promise<number | null> {
    for (let attempt = 0; attempt < 8; attempt++) {
      const price = this.priceOf(future);
      if (price != null) return price;
      if (!this.angel.connected() && !this.kotak.connected()) return null;
      await new Promise((resolve) => window.setTimeout(resolve, 400));
    }
    return this.priceOf(future);
  }

  private priceOf(contract: GoldMiniContract | null): number | null {
    if (!contract) return null;
    const angel = this.angel.prices()[contract.token];
    if (angel != null && angel > 0) return angel;
    const kotak = this.kotak.prices()[contract.token];
    return kotak != null && kotak > 0 ? kotak : null;
  }

  private async loadBars(future: GoldMiniContract | null): Promise<PriceBar[]> {
    if (!future) return [];
    if (this.angel.connected()) {
      try {
        return await this.angel.candles(future.token);
      } catch {
        // Kotak candles can still be used.
      }
    }
    if (this.kotak.connected()) {
      try {
        await this.kotak.loadCandles(future.token);
      } catch {
        // Tick candles may still exist.
      }
      return this.kotak.candles(future.token);
    }
    return [];
  }

  private async loadReport() {
    try {
      const to = new Date();
      const from = new Date(to.getTime() - 7 * 24 * 60 * 60 * 1000);
      const report = await this.report.load(from, to);
      return report.goldm.rows;
    } catch {
      return [];
    }
  }
}
