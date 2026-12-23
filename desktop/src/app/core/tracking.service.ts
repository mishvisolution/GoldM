import { effect, Injectable, inject, signal } from '@angular/core';
import { errorMessage } from './api';
import { MarketService } from './market.service';
import { Candle, CaptureRegion, LotTrade, PriceTick, RegionRect } from './models';
import { analyzeChart, readPrice } from './screen-reader';
import { decideLot, emptyPlan, LotPlan } from './lot-plan';
import { SessionStore } from './session.store';
import { TradeSettings } from './trade-settings';
import { readUserItem, writeUserItem } from './user-store';

type Direction = Candle['direction'];

interface OpenCandle {
  openedAtMs: number;
  closedAtMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  direction: Direction;
}

@Injectable({ providedIn: 'root' })
export class TrackingService {
  private readonly market = inject(MarketService);
  private readonly trade = inject(TradeSettings);
  private timer: number | null = null;
  private reading = false;
  private bucket: OpenCandle | null = null;
  private lastSavedPrice: number | null = null;
  private lastLoggedBuy: number | null = null;
  private lastLoggedSell: number | null = null;
  private suspectPrice: number | null = null;
  private pendingBuy: number | null = null;
  private pendingSell: number | null = null;
  private lastCandlePost = 0;
  private lastPreviewAt = 0;
  private lastMarkedSell: number | null = null;

  readonly buyRegion = signal<RegionRect | null>(null);
  readonly sellRegion = signal<RegionRect | null>(null);
  readonly chartRegion = signal<RegionRect | null>(null);
  readonly buyLotRegion = signal<RegionRect | null>(null);
  readonly placeBuyRegion = signal<RegionRect | null>(null);
  readonly sellLotRegion = signal<RegionRect | null>(null);
  readonly placeSellRegion = signal<RegionRect | null>(null);
  readonly running = signal(false);
  readonly price = signal<number | null>(null);
  readonly buyPrice = signal<number | null>(null);
  readonly sellPrice = signal<number | null>(null);
  readonly direction = signal<Direction>('Unknown');
  readonly status = signal('Idle');
  readonly error = signal<string | null>(null);
  readonly candles = signal<Candle[]>([]);
  readonly ticks = signal<PriceTick[]>([]);
  readonly liveCandle = signal<Candle | null>(null);
  readonly buyPreview = signal<string | null>(null);
  readonly sellPreview = signal<string | null>(null);
  readonly chartPreview = signal<string | null>(null);
  readonly candleSeconds = signal(60);
  private accountId: number | null = null;
  private deskReady = false;
  readonly ticksToday = signal(0);
  readonly candlesToday = signal(0);
  readonly lotTrades = signal<LotTrade[]>([]);
  readonly sessionStartedAt = signal<number | null>(null);
  readonly planBadge = signal('Watch');
  readonly planNote = signal('Watching for a dip before buying a lot.');
  private plan: LotPlan = emptyPlan();

  constructor() {
    const session = inject(SessionStore);
    effect(() => {
      const id = session.user()?.userId ?? null;
      if (this.deskReady && id === this.accountId) return;
      this.deskReady = true;
      this.accountId = id;
      this.halt();
      this.bucket = null;
      this.clearDesk();
      this.loadDesk(id);
    });
  }

  async loadRegions(): Promise<void> {
    const owner = this.accountId;
    const regions = await this.market.regions();
    if (owner !== this.accountId) return;
    for (const region of regions) this.applyRegion(region);
  }

  applyRegion(region: CaptureRegion): void {
    const rect: RegionRect = {
      x: region.screenX,
      y: region.screenY,
      width: region.width,
      height: region.height,
      scaleFactor: region.scaleFactor
    };
    if (region.regionType === 'Buy' || region.regionType === 'Value') this.buyRegion.set(rect);
    if (region.regionType === 'Sell') this.sellRegion.set(rect);
    if (region.regionType === 'Chart') this.chartRegion.set(rect);
  }

  rememberDraw(kind: 'buyLot' | 'placeBuy' | 'sellLot' | 'placeSell', rect: RegionRect): void {
    if (kind === 'buyLot') this.buyLotRegion.set(rect);
    if (kind === 'placeBuy') this.placeBuyRegion.set(rect);
    if (kind === 'sellLot') this.sellLotRegion.set(rect);
    if (kind === 'placeSell') this.placeSellRegion.set(rect);
    this.persistClickRegions();
  }

  persistClickRegions(): void {
    writeUserItem(this.accountId, 'extra_regions', JSON.stringify({
      buyLot: this.buyLotRegion(),
      placeBuy: this.placeBuyRegion(),
      sellLot: this.sellLotRegion(),
      placeSell: this.placeSellRegion()
    }));
  }

  setCandleSeconds(value: number): void {
    const next = Math.min(3600, Math.max(5, Math.round(value)));
    this.candleSeconds.set(next);
    writeUserItem(this.accountId, 'candle_seconds', String(next));
  }

  async refreshHistory(): Promise<void> {
    const owner = this.accountId;
    const [summary, candles, ticks, lotTrades] = await Promise.all([
      this.market.summary(),
      this.market.candles(),
      this.market.ticks(),
      this.market.lotTrades()
    ]);
    if (owner !== this.accountId) return;
    this.candles.set(candles);
    this.ticks.set(ticks);
    this.lotTrades.set(lotTrades);
    this.ticksToday.set(summary.ticksToday);
    this.candlesToday.set(summary.candlesToday);
    if (this.price() == null && summary.lastPrice != null) {
      this.price.set(summary.lastPrice);
      this.direction.set(asDirection(summary.lastDirection));
    }
  }

  async testRead(): Promise<void> {
    this.error.set(null);
    const shot = await this.capture();
    if (!shot) return;
    await this.inspect(shot, false);
    this.status.set(this.price() == null ? 'Test finished — price was not readable' : 'Test read complete');
  }

  start(): void {
    if (this.timer != null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (!window.goldm?.isDesktop) {
      this.error.set('Screen capture runs in the GoldM desktop window.');
      return;
    }
    if (!this.buyRegion() || !this.sellRegion()) {
      this.error.set('Select Buy and Sell on the Chrome window first.');
      return;
    }
    this.error.set(null);
    this.buyPrice.set(null);
    this.sellPrice.set(null);
    this.price.set(null);
    this.suspectPrice = null;
    this.pendingBuy = null;
    this.pendingSell = null;
    this.lastLoggedBuy = null;
    this.lastLoggedSell = null;
    this.running.set(true);
    this.status.set('Checking the first price');
    void this.sample();
    this.timer = window.setInterval(() => void this.sample(), 100);
  }

  stop(): void {
    this.halt();
    if (this.bucket) void this.publishCandle(this.bucket);
  }

  private halt(): void {
    if (this.timer != null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    this.running.set(false);
    this.status.set('Idle');
  }

  private clearDesk(): void {
    this.buyRegion.set(null);
    this.sellRegion.set(null);
    this.chartRegion.set(null);
    this.buyLotRegion.set(null);
    this.placeBuyRegion.set(null);
    this.sellLotRegion.set(null);
    this.placeSellRegion.set(null);
    this.price.set(null);
    this.buyPrice.set(null);
    this.sellPrice.set(null);
    this.direction.set('Unknown');
    this.error.set(null);
    this.candles.set([]);
    this.ticks.set([]);
    this.liveCandle.set(null);
    this.buyPreview.set(null);
    this.sellPreview.set(null);
    this.chartPreview.set(null);
    this.ticksToday.set(0);
    this.candlesToday.set(0);
    this.lotTrades.set([]);
    this.sessionStartedAt.set(null);
    this.plan = emptyPlan();
    this.planBadge.set('Watch');
    this.planNote.set('Watching for a dip before buying a lot.');
    this.lastSavedPrice = null;
    this.lastLoggedBuy = null;
    this.lastLoggedSell = null;
    this.suspectPrice = null;
    this.pendingBuy = null;
    this.pendingSell = null;
    this.lastMarkedSell = null;
  }

  private loadDesk(userId: number | null): void {
    const raw = readUserItem(userId, 'extra_regions');
    this.buyLotRegion.set(readExtraRegion(raw, 'buyLot'));
    this.placeBuyRegion.set(readExtraRegion(raw, 'placeBuy'));
    this.sellLotRegion.set(readExtraRegion(raw, 'sellLot'));
    this.placeSellRegion.set(readExtraRegion(raw, 'placeSell'));
    const seconds = Number(readUserItem(userId, 'candle_seconds'));
    this.candleSeconds.set(Number.isFinite(seconds) && seconds >= 5 ? Math.min(3600, seconds) : 60);
  }

  private async sample(): Promise<void> {
    if (this.reading || !this.running()) return;
    this.reading = true;
    try {
      const shot = await this.capture();
      if (!shot) return;
      await this.inspect(shot, true);
    } catch (error) {
      this.error.set(errorMessage(error, 'The screen read failed.'));
    } finally {
      this.reading = false;
    }
  }

  private async capture() {
    const bridge = window.goldm;
    if (!bridge?.isDesktop) {
      this.error.set('Screen capture runs in the GoldM desktop window.');
      return null;
    }
    const buy = this.buyRegion();
    const sell = this.sellRegion();
    const chart = this.chartRegion();
    if (!buy || !sell) {
      this.error.set('Select Buy and Sell on the Chrome window first.');
      return null;
    }
    const shot = await bridge.capture({ buy, sell, chart });
    const now = Date.now();
    if (now - this.lastPreviewAt > 2000) {
      this.lastPreviewAt = now;
      this.buyPreview.set(shot.buyPng ? `data:image/png;base64,${shot.buyPng}` : null);
      this.sellPreview.set(shot.sellPng ? `data:image/png;base64,${shot.sellPng}` : null);
      this.chartPreview.set(shot.chartPng ? `data:image/png;base64,${shot.chartPng}` : null);
    }
    return shot;
  }

  private async inspect(shot: { buyPng: string | null; sellPng: string | null; chartPng: string | null }, persist: boolean): Promise<void> {
    let chartDirection: Direction = 'Unknown';
    if (shot.chartPng) {
      const chart = await analyzeChart(shot.chartPng);
      chartDirection = chart.direction;
      this.direction.set(chartDirection);
    }

    const buyRead = shot.buyPng ? await readPrice(shot.buyPng) : { price: null, raw: '' };
    const sellRead = shot.sellPng ? await readPrice(shot.sellPng) : { price: null, raw: '' };
    const buyDecision = this.acceptSide(buyRead.price, this.buyPrice(), this.pendingBuy);
    const sellDecision = this.acceptSide(sellRead.price, this.sellPrice(), this.pendingSell);
    this.pendingBuy = buyDecision.pending;
    this.pendingSell = sellDecision.pending;
    const buy = buyDecision.price;
    const sell = sellDecision.price;
    if (buy != null) this.buyPrice.set(buy);
    if (sell != null) this.sellPrice.set(sell);
    if (persist) this.applyPlan(Date.now());
    const quote = quotePrice(buy ?? this.buyPrice(), sell ?? this.sellPrice());
    const price = this.acceptPrice(quote);
    if (price == null) {
      this.status.set(this.buyPrice() == null || this.sellPrice() == null
        ? 'Checking the first price'
        : 'Buy and sell prices were not readable');
      return;
    }

    this.price.set(price);
    const direction = chartDirection === 'Unknown' ? (this.bucket && price < this.bucket.open ? 'Bear' : 'Bull') : chartDirection;
    this.direction.set(direction);
    this.status.set('Reading every 0.1s');
    if (!persist) return;

    const now = Date.now();
    this.advanceCandle(price, direction, now);
    const buyChanged = buy != null && (this.lastLoggedBuy == null || !samePrice(this.lastLoggedBuy, buy));
    const sellChanged = sell != null && (this.lastLoggedSell == null || !samePrice(this.lastLoggedSell, sell));
    if (buyChanged && buy != null) {
      await this.logTick(now, buy, `Buy ${formatPrice(buy)}`, direction);
      this.lastLoggedBuy = buy;
    }
    if (sellChanged && sell != null) {
      await this.logTick(now, sell, `Sell ${formatPrice(sell)}`, direction);
      this.lastLoggedSell = sell;
    }
    if ((buyChanged || sellChanged || now - this.lastCandlePost > 8000) && this.bucket) {
      this.lastCandlePost = now;
      await this.publishCandle(this.bucket);
    }
  }

  private async logTick(at: number, price: number, rawText: string, direction: Direction): Promise<void> {
    const owner = this.accountId;
    const tick = await this.market.saveTick({
      capturedAt: new Date(at).toISOString(),
      price,
      rawText,
      direction
    });
    if (owner !== this.accountId) return;
    this.lastSavedPrice = price;
    this.ticks.update((rows) => [...rows, tick].slice(-200));
    this.ticksToday.update((count) => count + 1);
    this.rememberSessionTick(tick);
  }

  async beginSession(): Promise<void> {
    const owner = this.accountId;
    const trades = await this.market.lotTrades();
    if (owner !== this.accountId) return;
    this.lotTrades.set(trades);
    const openTrade = trades
      .filter((trade) => !trade.soldAt && trade.buyPrice > 0)
      .sort((left, right) => right.boughtAt.localeCompare(left.boughtAt))[0] ?? null;
    const startedAt = Date.now();
    this.sessionStartedAt.set(startedAt);
    this.lastMarkedSell = openTrade?.sellPrice ?? null;
    if (openTrade) {
      this.plan = { open: { price: openTrade.buyPrice, lots: 1 }, lastSell: null, lastExitSell: null, realized: 0, scenario: 'S4', sellHistory: [], buys: 1, losses: 0, wide: false };
      this.planBadge.set('S4');
      this.planNote.set(`S4. Open lot resumed. After profit reaches ${this.trade.profitPercent()}%, a Sell drop holds while profit stays above that gap and sets a new floor of current profit minus 0.25. Sell a loss at ${this.trade.lossPercent()}%.`);
    } else {
      this.plan = emptyPlan();
      this.planBadge.set('S1');
      this.planNote.set('S1. Waiting for the first Sell price.');
    }
    this.writeDeskSession({
      startedAt,
      ticks: [],
      trades: [],
      rounds: openTrade ? [{
        capturedAt: openTrade.boughtAt,
        buyPrice: openTrade.buyPrice,
        sellPrice: openTrade.sellPrice ?? openTrade.buyPrice,
        profit: openTrade.profit ?? 0,
        status: 'Hold',
        scenario: openTrade.scenario || 'S4'
      }] : [],
      plan: {
        note: this.planNote(),
        badge: this.planBadge(),
        realized: 0,
        scenario: this.plan.scenario,
        openBuy: this.plan.open?.price ?? null,
        markSell: null,
        openPnl: null
      }
    });
  }

  private applyPlan(at: number): void {
    const owner = this.accountId;
    if (this.sessionStartedAt() == null) return;
    const buy = this.buyPrice();
    const sell = this.sellPrice();
    if (buy == null || sell == null) return;
    const decision = decideLot(this.plan, buy, sell, 1, this.trade.profitPercent(), this.trade.lossPercent(), false, this.trade.sellWindows());
    const scenarioChanged = decision.scenario !== this.plan.scenario;
    const entry = this.plan.open?.price ?? null;
    this.plan = decision.plan;
    this.planBadge.set(decision.badge);
    this.planNote.set(decision.note);
    const session = this.readDeskSession();
    const open = decision.plan.open;
    session.plan = {
      note: decision.note,
      badge: decision.badge,
      realized: decision.plan.realized,
      scenario: decision.scenario,
      openBuy: open?.price ?? null,
      markSell: open ? sell : null,
      openPnl: open ? roundMoney(sell - open.price) : null
    };
    if (decision.action === 'buy') {
      const profit = roundMoney(sell - decision.price);
      session.rounds.push({
        capturedAt: new Date(at).toISOString(),
        buyPrice: decision.price,
        sellPrice: sell,
        profit,
        status: 'Hold',
        scenario: decision.scenario
      });
      this.lastMarkedSell = sell;
      void this.market.openLot({
        boughtAt: new Date(at).toISOString(),
        buyPrice: decision.price,
        sellPrice: sell,
        scenario: decision.scenario
      }).then((saved) => this.rememberLot(saved, owner)).catch(() => this.error.set('The buy could not be saved.'));
    }
    if (decision.action === 'hold' && open) {
      const holding = [...session.rounds].reverse().find((row) => row.status === 'Hold');
      if (holding) {
        holding.sellPrice = sell;
        holding.profit = roundMoney(sell - holding.buyPrice);
        holding.scenario = decision.scenario;
      }
      if (this.lastMarkedSell == null || !samePrice(this.lastMarkedSell, sell)) {
        this.lastMarkedSell = sell;
        void this.market.markLot({ sellPrice: sell }).then((saved) => this.rememberLot(saved, owner)).catch(() => this.error.set('The hold could not be saved.'));
      }
    }
    if (decision.action === 'sell' && entry != null) {
      const profit = roundMoney(decision.price - entry);
      const holding = [...session.rounds].reverse().find((row) => row.status === 'Hold');
      if (holding) {
        holding.sellPrice = decision.price;
        holding.profit = profit;
        holding.status = 'Sold';
        holding.scenario = decision.scenario;
      } else {
        session.rounds.push({
          capturedAt: new Date(at).toISOString(),
          buyPrice: entry,
          sellPrice: decision.price,
          profit,
          status: 'Sold',
          scenario: decision.scenario
        });
      }
      this.lastMarkedSell = null;
      void this.market.closeLot({
        soldAt: new Date(at).toISOString(),
        sellPrice: decision.price,
        scenario: decision.scenario
      }).then((saved) => this.rememberLot(saved, owner)).catch(() => this.error.set('The sell could not be saved.'));
    }
    if (decision.action !== 'hold' || scenarioChanged) {
      session.trades.push({
        capturedAt: new Date(at).toISOString(),
        action: decision.action,
        price: decision.price,
        lots: 1,
        profit: decision.profit,
        scenario: decision.scenario
      });
    }
    this.writeDeskSession(session);
  }

  private rememberLot(saved: LotTrade, owner: number | null): void {
    if (owner !== this.accountId) return;
    this.lotTrades.update((rows) => {
      const index = rows.findIndex((row) => row.lotTradeId === saved.lotTradeId);
      if (index < 0) return [...rows, saved];
      return rows.map((row, i) => (i === index ? saved : row));
    });
  }

  private rememberSessionTick(tick: PriceTick): void {
    if (this.sessionStartedAt() == null) return;
    const session = this.readDeskSession();
    session.ticks.push({
      capturedAt: tick.capturedAt,
      price: tick.price,
      rawText: tick.rawText
    });
    this.writeDeskSession(session);
  }

  private advanceCandle(price: number, direction: Direction, now: number): void {
    const intervalMs = this.candleSeconds() * 1000;
    const openedAtMs = Math.floor(now / intervalMs) * intervalMs;
    if (!this.bucket || this.bucket.openedAtMs !== openedAtMs) {
      const previous = this.bucket;
      this.bucket = {
        openedAtMs,
        closedAtMs: now,
        open: price,
        high: price,
        low: price,
        close: price,
        direction
      };
      this.liveCandle.set(toCandle(this.bucket));
      if (previous) void this.publishCandle(previous);
      return;
    }

    this.bucket.close = price;
    this.bucket.high = Math.max(this.bucket.high, price);
    this.bucket.low = Math.min(this.bucket.low, price);
    this.bucket.closedAtMs = now;
    if (direction !== 'Unknown') this.bucket.direction = direction;
    this.liveCandle.set(toCandle(this.bucket));
  }

  private async publishCandle(bucket: OpenCandle): Promise<void> {
    const owner = this.accountId;
    try {
      const saved = await this.market.saveCandle({
        openedAt: new Date(bucket.openedAtMs).toISOString(),
        closedAt: new Date(bucket.closedAtMs).toISOString(),
        intervalSeconds: this.candleSeconds(),
        open: bucket.open,
        high: bucket.high,
        low: bucket.low,
        close: bucket.close,
        direction: bucket.direction
      });
      if (owner !== this.accountId) return;
      this.candles.update((rows) => upsertCandle(rows, saved));
      this.candlesToday.set(this.candles().filter((row) => sameUtcDay(row.openedAt)).length);
    } catch (error) {
      if (owner !== this.accountId) return;
      this.error.set(errorMessage(error, 'Could not save the candle.'));
    }
  }

  private acceptSide(price: number | null, last: number | null, pending: number | null): { price: number | null; pending: number | null } {
    if (price == null) return { price: null, pending };
    const steady = last != null && price / last <= 1.25 && price / last >= 0.8;
    if (steady) return { price, pending: null };
    if (pending != null && samePrice(pending, price)) return { price, pending: null };
    return { price: null, pending: price };
  }

  private acceptPrice(price: number | null): number | null {
    if (price == null) return null;
    const last = this.price();
    if (last == null) {
      this.suspectPrice = null;
      return price;
    }
    const ratio = price / last;
    if (ratio <= 1.25 && ratio >= 0.8) {
      this.suspectPrice = null;
      return price;
    }
    if (this.suspectPrice != null && samePrice(this.suspectPrice, price)) {
      this.suspectPrice = null;
      return price;
    }
    this.suspectPrice = price;
    return null;
  }

  private readDeskSession(): ReturnType<typeof readSession> {
    return readSession(readUserItem(this.accountId, 'session'));
  }

  private writeDeskSession(session: ReturnType<typeof readSession>): void {
    writeUserItem(this.accountId, 'session', JSON.stringify(session));
  }
}

function readExtraRegion(raw: string | null, kind: 'buyLot' | 'placeBuy' | 'sellLot' | 'placeSell'): RegionRect | null {
  try {
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      buyLot?: RegionRect;
      placeBuy?: RegionRect;
      sellLot?: RegionRect;
      placeSell?: RegionRect;
      lots?: RegionRect;
      order?: RegionRect;
    };
    const rect = parsed[kind] ?? (kind === 'buyLot' ? parsed.lots : kind === 'placeBuy' ? parsed.order : null);
    if (!rect || !Number.isFinite(rect.x) || !Number.isFinite(rect.y) || !(rect.width >= 1) || !(rect.height >= 1)) return null;
    return {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      scaleFactor: rect.scaleFactor || 1
    };
  } catch {
    return null;
  }
}

function readSession(raw: string | null): {
  startedAt: number;
  ticks: { capturedAt: string; price: number | null; rawText: string | null }[];
  trades: { capturedAt: string; action: 'buy' | 'sell' | 'hold'; price: number; lots: number; profit: number | null; scenario: string }[];
  rounds: { capturedAt: string; buyPrice: number; sellPrice: number; profit: number; status: 'Hold' | 'Sold'; scenario: string }[];
  plan: { note: string; badge: string; realized: number; scenario: string; openBuy: number | null; markSell: number | null; openPnl: number | null };
} {
  const empty = {
    startedAt: Date.now(),
    ticks: [],
    trades: [],
    rounds: [],
    plan: {
      note: 'S1. Waiting for the first Sell price.',
      badge: 'S1',
      realized: 0,
      scenario: 'S1',
      openBuy: null,
      markSell: null,
      openPnl: null
    }
  };
  try {
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as {
      startedAt?: number;
      ticks?: { capturedAt: string; price: number | null; rawText: string | null }[];
      trades?: { capturedAt: string; action: 'buy' | 'sell' | 'hold'; price: number; lots: number; profit: number | null; scenario?: string }[];
      rounds?: { capturedAt: string; buyPrice: number; sellPrice: number; profit: number; status?: 'Hold' | 'Sold'; scenario: string }[];
      plan?: { note?: string; badge?: string; realized?: number; scenario?: string; openBuy?: number | null; markSell?: number | null; openPnl?: number | null };
    };
    return {
      startedAt: Number(parsed.startedAt) || Date.now(),
      ticks: Array.isArray(parsed.ticks) ? parsed.ticks : [],
      trades: Array.isArray(parsed.trades) ? parsed.trades.map((trade) => ({ ...trade, scenario: trade.scenario || '' })) : [],
      rounds: Array.isArray(parsed.rounds) ? parsed.rounds.map((round) => ({ ...round, status: round.status === 'Hold' ? 'Hold' as const : 'Sold' as const })) : [],
      plan: {
        note: parsed.plan?.note || empty.plan.note,
        badge: parsed.plan?.badge || empty.plan.badge,
        realized: Number(parsed.plan?.realized) || 0,
        scenario: parsed.plan?.scenario || parsed.plan?.badge || 'S1',
        openBuy: numberOrNull(parsed.plan?.openBuy),
        markSell: numberOrNull(parsed.plan?.markSell),
        openPnl: numberOrNull(parsed.plan?.openPnl)
      }
    };
  } catch {
    return empty;
  }
}

function roundMoney(value: number): number {
  return Number(value.toFixed(4));
}

function numberOrNull(value: unknown): number | null {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function formatPrice(value: number): string {
  return value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

function quotePrice(buy: number | null, sell: number | null): number | null {
  if (buy != null && sell != null) return (buy + sell) / 2;
  return buy ?? sell;
}

function samePrice(left: number, right: number): boolean {
  return Math.abs(left - right) <= Math.max(0.05, Math.abs(right) * 0.0005);
}

function asDirection(value: string | null): Direction {
  if (value === 'Bull' || value === 'Bear' || value === 'Unknown') return value;
  return 'Unknown';
}

function toCandle(bucket: OpenCandle): Candle {
  return {
    candleLogId: 0,
    openedAt: new Date(bucket.openedAtMs).toISOString(),
    closedAt: new Date(bucket.closedAtMs).toISOString(),
    intervalSeconds: Math.round((bucket.closedAtMs - bucket.openedAtMs) / 1000) || 60,
    open: bucket.open,
    high: bucket.high,
    low: bucket.low,
    close: bucket.close,
    direction: bucket.direction,
    source: 'Screen'
  };
}

function upsertCandle(rows: Candle[], saved: Candle): Candle[] {
  const stamp = Math.floor(new Date(saved.openedAt).getTime() / 1000);
  const index = rows.findIndex((row) => Math.floor(new Date(row.openedAt).getTime() / 1000) === stamp);
  const next = index >= 0 ? rows.map((row, i) => (i === index ? saved : row)) : [...rows, saved];
  return next.sort((left, right) => new Date(left.openedAt).getTime() - new Date(right.openedAt).getTime());
}

function sameUtcDay(value: string): boolean {
  const date = new Date(value);
  const now = new Date();
  return date.getUTCFullYear() === now.getUTCFullYear()
    && date.getUTCMonth() === now.getUTCMonth()
    && date.getUTCDate() === now.getUTCDate();
}
