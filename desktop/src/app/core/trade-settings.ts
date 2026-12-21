import { effect, inject, Injectable, computed, signal } from '@angular/core';
import { AuthService, TradeSettingsBody } from './auth.service';
import { cleanSellCount, SELL_KEEP, SELL_LONG, SELL_WINDOW, sellStoreOf, useSellWindows } from './lot-plan';
import { SessionStore } from './session.store';
import { readUserItem, writeUserItem } from './user-store';

const STORAGE_NAME = 'trade_settings';

interface StoredTradeSettings {
  availableBalance: number;
  minLot: number;
  lotSize: number;
  marginRequired: number;
  profitPercent: number;
  lossPercent: number;
  minutes: number;
  lotSize2: number;
  profit2Percent: number;
  loss2Percent: number;
  minutes2: number;
  lotSize3: number;
  profit3Percent: number;
  loss3Percent: number;
  minutes3: number;
  sellFirst: number;
  sellLater: number;
  sellAfterLoss: number;
}

@Injectable({ providedIn: 'root' })
export class TradeSettings {
  readonly availableBalance = signal(0);
  readonly minLot = signal(0.01);
  readonly lotSize = signal(1);
  readonly profitPercent = signal(2.5);
  readonly lossPercent = signal(2.5);
  readonly minutes = signal(0);
  readonly lotSize2 = signal(1);
  readonly profit2Percent = signal(2.5);
  readonly loss2Percent = signal(2.5);
  readonly minutes2 = signal(0);
  readonly lotSize3 = signal(1);
  readonly profit3Percent = signal(2.5);
  readonly loss3Percent = signal(2.5);
  readonly minutes3 = signal(0);
  readonly sellFirst = signal(SELL_WINDOW);
  readonly sellLater = signal(SELL_KEEP);
  readonly sellAfterLoss = signal(SELL_LONG);
  readonly marginRequired = signal(0);
  readonly maxLot = computed(() => lotFromMargin(this.availableBalance(), this.marginRequired(), this.minLot()));
  private owner: number | null = null;
  private hydrating = true;
  private loadTicket = 0;
  private readonly auth = inject(AuthService);

  constructor() {
    const session = inject(SessionStore);
    effect(() => {
      const id = session.user()?.userId ?? null;
      if (!this.hydrating && id === this.owner) return;
      this.owner = id;
      this.hydrating = true;
      this.availableBalance.set(0);
      this.minLot.set(0.01);
      this.lotSize.set(1);
      this.profitPercent.set(2.5);
      this.lossPercent.set(2.5);
      this.minutes.set(0);
      this.lotSize2.set(1);
      this.profit2Percent.set(2.5);
      this.loss2Percent.set(2.5);
      this.minutes2.set(0);
      this.lotSize3.set(1);
      this.profit3Percent.set(2.5);
      this.loss3Percent.set(2.5);
      this.minutes3.set(0);
      this.sellFirst.set(SELL_WINDOW);
      this.sellLater.set(SELL_KEEP);
      this.sellAfterLoss.set(SELL_LONG);
      this.marginRequired.set(0);
      this.applyStored(readStored(id));
      this.syncSellWindows();
      this.hydrating = false;
      if (id != null) void this.loadAccount();
    });
    window.addEventListener('storage', (event) => {
      if (event.key !== `goldm_u_${this.owner ?? 0}_${STORAGE_NAME}`) return;
      this.hydrating = true;
      this.applyStored(readStored(this.owner));
      this.syncSellWindows();
      this.hydrating = false;
    });
  }

  setAvailableBalance(value: number): void {
    this.availableBalance.set(clean(value));
    this.persist();
  }

  setMinLot(value: number): void {
    this.minLot.set(clean(value));
    this.persist();
  }

  setLotSize(value: number): void {
    this.lotSize.set(clean(value));
    this.persist();
  }

  setProfitPercent(value: number): void {
    this.profitPercent.set(percent(value));
    this.persist();
  }

  setLossPercent(value: number): void {
    this.lossPercent.set(percent(value));
    this.persist();
  }

  setMinutes(value: number): void {
    this.minutes.set(clean(value));
    this.persist();
  }

  setLotSize2(value: number): void {
    this.lotSize2.set(clean(value));
    this.persist();
  }

  setProfit2Percent(value: number): void {
    this.profit2Percent.set(percent(value));
    this.persist();
  }

  setLoss2Percent(value: number): void {
    this.loss2Percent.set(percent(value));
    this.persist();
  }

  setMinutes2(value: number): void {
    this.minutes2.set(clean(value));
    this.persist();
  }

  setLotSize3(value: number): void {
    this.lotSize3.set(clean(value));
    this.persist();
  }

  setProfit3Percent(value: number): void {
    this.profit3Percent.set(percent(value));
    this.persist();
  }

  setLoss3Percent(value: number): void {
    this.loss3Percent.set(percent(value));
    this.persist();
  }

  setMinutes3(value: number): void {
    this.minutes3.set(clean(value));
    this.persist();
  }

  setSellFirst(value: number): void {
    this.sellFirst.set(cleanSellCount(value, SELL_WINDOW));
    this.syncSellWindows();
    this.persist();
  }

  setSellLater(value: number): void {
    this.sellLater.set(cleanSellCount(value, SELL_KEEP));
    this.syncSellWindows();
    this.persist();
  }

  setSellAfterLoss(value: number): void {
    this.sellAfterLoss.set(cleanSellCount(value, SELL_LONG));
    this.syncSellWindows();
    this.persist();
  }

  sellWindows(): { first: number; later: number; afterLoss: number } {
    return { first: this.sellFirst(), later: this.sellLater(), afterLoss: this.sellAfterLoss() };
  }

  sellStore(): number {
    return sellStoreOf(this.sellWindows());
  }

  async saveForUser(): Promise<void> {
    const saved = await this.auth.saveTradeSettings({ saved: true, ...this.snapshot() });
    this.hydrating = true;
      this.applyAccount(saved);
    this.syncSellWindows();
    this.hydrating = false;
    this.persist();
  }

  private async loadAccount(): Promise<void> {
    const ticket = ++this.loadTicket;
    const owner = this.owner;
    try {
      const row = await this.auth.tradeSettings();
      if (ticket !== this.loadTicket || owner !== this.owner || !row.saved) return;
      this.hydrating = true;
      this.applyAccount(row);
      this.syncSellWindows();
      this.hydrating = false;
      this.persist();
    } catch {
      // Keep the values already on this computer until Save succeeds.
    }
  }

  private snapshot(): Omit<TradeSettingsBody, 'saved'> {
    return {
      lotSize: this.lotSize(),
      profitPercent: this.profitPercent(),
      lossPercent: this.lossPercent(),
      minutes: this.minutes(),
      lotSize2: this.lotSize2(),
      profit2Percent: this.profit2Percent(),
      loss2Percent: this.loss2Percent(),
      minutes2: this.minutes2(),
      lotSize3: this.lotSize3(),
      profit3Percent: this.profit3Percent(),
      loss3Percent: this.loss3Percent(),
      minutes3: this.minutes3(),
      sellFirst: this.sellFirst(),
      sellLater: this.sellLater(),
      sellAfterLoss: this.sellAfterLoss()
    };
  }

  private applyAccount(row: TradeSettingsBody): void {
    this.lotSize.set(clean(Number(row.lotSize)));
    this.profitPercent.set(percent(Number(row.profitPercent)));
    this.lossPercent.set(percent(Number(row.lossPercent)));
    this.minutes.set(clean(Number(row.minutes)));
    this.lotSize2.set(row.lotSize2 == null ? 1 : clean(Number(row.lotSize2)));
    this.profit2Percent.set(row.profit2Percent == null ? 2.5 : percent(Number(row.profit2Percent)));
    this.loss2Percent.set(row.loss2Percent == null ? 2.5 : percent(Number(row.loss2Percent)));
    this.minutes2.set(clean(Number(row.minutes2)));
    this.lotSize3.set(row.lotSize3 == null ? 1 : clean(Number(row.lotSize3)));
    this.profit3Percent.set(row.profit3Percent == null ? 2.5 : percent(Number(row.profit3Percent)));
    this.loss3Percent.set(row.loss3Percent == null ? 2.5 : percent(Number(row.loss3Percent)));
    this.minutes3.set(clean(Number(row.minutes3)));
    if (row.sellFirst != null) this.sellFirst.set(cleanSellCount(Number(row.sellFirst), SELL_WINDOW));
    if (row.sellLater != null) this.sellLater.set(cleanSellCount(Number(row.sellLater), SELL_KEEP));
    if (row.sellAfterLoss != null) this.sellAfterLoss.set(cleanSellCount(Number(row.sellAfterLoss), SELL_LONG));
  }

  private syncSellWindows(): void {
    useSellWindows(this.sellWindows());
  }

  setMarginRequired(value: number): void {
    this.marginRequired.set(clean(value));
    this.persist();
  }

  private applyStored(stored: StoredTradeSettings | null): void {
    if (!stored) return;
    this.availableBalance.set(stored.availableBalance);
    this.minLot.set(stored.minLot);
    this.lotSize.set(stored.lotSize);
    this.marginRequired.set(stored.marginRequired);
    this.profitPercent.set(stored.profitPercent);
    this.lossPercent.set(stored.lossPercent);
    this.minutes.set(stored.minutes);
    this.lotSize2.set(stored.lotSize2);
    this.profit2Percent.set(stored.profit2Percent);
    this.loss2Percent.set(stored.loss2Percent);
    this.minutes2.set(stored.minutes2);
    this.lotSize3.set(stored.lotSize3);
    this.profit3Percent.set(stored.profit3Percent);
    this.loss3Percent.set(stored.loss3Percent);
    this.minutes3.set(stored.minutes3);
    this.sellFirst.set(stored.sellFirst);
    this.sellLater.set(stored.sellLater);
    this.sellAfterLoss.set(stored.sellAfterLoss);
  }

  private persist(): void {
    const payload: StoredTradeSettings = {
      availableBalance: this.availableBalance(),
      minLot: this.minLot(),
      lotSize: this.lotSize(),
      marginRequired: this.marginRequired(),
      profitPercent: this.profitPercent(),
      lossPercent: this.lossPercent(),
      minutes: this.minutes(),
      lotSize2: this.lotSize2(),
      profit2Percent: this.profit2Percent(),
      loss2Percent: this.loss2Percent(),
      minutes2: this.minutes2(),
      lotSize3: this.lotSize3(),
      profit3Percent: this.profit3Percent(),
      loss3Percent: this.loss3Percent(),
      minutes3: this.minutes3(),
      sellFirst: this.sellFirst(),
      sellLater: this.sellLater(),
      sellAfterLoss: this.sellAfterLoss()
    };
    if (this.hydrating) return;
    writeUserItem(this.owner, STORAGE_NAME, JSON.stringify(payload));
  }
}

function lotFromMargin(balance: number, margin: number, minLot: number): number {
  if (!(balance > 0) || !(margin > 0)) return 0;
  const raw = balance / margin;
  if (!(minLot > 0)) return raw;
  const steps = Math.floor((raw + 1e-8) / minLot);
  return Number((steps * minLot).toFixed(8));
}

function percent(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 2.5;
  return Math.min(100, value);
}

function clean(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

function readStored(userId: number | null): StoredTradeSettings | null {
  try {
    const raw = readUserItem(userId, STORAGE_NAME);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTradeSettings>;
    return {
      availableBalance: clean(Number(parsed.availableBalance)),
      minLot: clean(Number(parsed.minLot)),
      lotSize: parsed.lotSize == null ? 1 : clean(Number(parsed.lotSize)),
      marginRequired: clean(Number(parsed.marginRequired)),
      profitPercent: parsed.profitPercent == null ? 2.5 : percent(Number(parsed.profitPercent)),
      lossPercent: parsed.lossPercent == null ? 2.5 : percent(Number(parsed.lossPercent)),
      minutes: parsed.minutes == null ? 0 : clean(Number(parsed.minutes)),
      lotSize2: parsed.lotSize2 == null ? 1 : clean(Number(parsed.lotSize2)),
      profit2Percent: parsed.profit2Percent == null ? 2.5 : percent(Number(parsed.profit2Percent)),
      loss2Percent: parsed.loss2Percent == null ? 2.5 : percent(Number(parsed.loss2Percent)),
      minutes2: parsed.minutes2 == null ? 0 : clean(Number(parsed.minutes2)),
      lotSize3: parsed.lotSize3 == null ? 1 : clean(Number(parsed.lotSize3)),
      profit3Percent: parsed.profit3Percent == null ? 2.5 : percent(Number(parsed.profit3Percent)),
      loss3Percent: parsed.loss3Percent == null ? 2.5 : percent(Number(parsed.loss3Percent)),
      minutes3: parsed.minutes3 == null ? 0 : clean(Number(parsed.minutes3)),
      sellFirst: parsed.sellFirst == null ? SELL_WINDOW : cleanSellCount(Number(parsed.sellFirst), SELL_WINDOW),
      sellLater: parsed.sellLater == null ? SELL_KEEP : cleanSellCount(Number(parsed.sellLater), SELL_KEEP),
      sellAfterLoss: parsed.sellAfterLoss == null ? SELL_LONG : cleanSellCount(Number(parsed.sellAfterLoss), SELL_LONG)
    };
  } catch {
    return null;
  }
}
