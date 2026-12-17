import { Injectable, computed, signal } from '@angular/core';

const STORAGE_KEY = 'goldm_trade_settings';

interface StoredTradeSettings {
  availableBalance: number;
  minLot: number;
  lotSize: number;
  marginRequired: number;
  profitPercent: number;
  lossPercent: number;
}

@Injectable({ providedIn: 'root' })
export class TradeSettings {
  readonly availableBalance = signal(0);
  readonly minLot = signal(0.01);
  readonly lotSize = signal(1);
  readonly profitPercent = signal(2.5);
  readonly lossPercent = signal(2.5);
  readonly marginRequired = signal(0);
  readonly maxLot = computed(() => lotFromMargin(this.availableBalance(), this.marginRequired(), this.minLot()));

  constructor() {
    this.applyStored(readStored());
    window.addEventListener('storage', (event) => {
      if (event.key !== STORAGE_KEY) return;
      this.applyStored(readStored());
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
  }

  private persist(): void {
    const payload: StoredTradeSettings = {
      availableBalance: this.availableBalance(),
      minLot: this.minLot(),
      lotSize: this.lotSize(),
      marginRequired: this.marginRequired(),
      profitPercent: this.profitPercent(),
      lossPercent: this.lossPercent()
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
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

function readStored(): StoredTradeSettings | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTradeSettings>;
    return {
      availableBalance: clean(Number(parsed.availableBalance)),
      minLot: clean(Number(parsed.minLot)),
      lotSize: parsed.lotSize == null ? 1 : clean(Number(parsed.lotSize)),
      marginRequired: clean(Number(parsed.marginRequired)),
      profitPercent: parsed.profitPercent == null ? 2.5 : percent(Number(parsed.profitPercent)),
      lossPercent: parsed.lossPercent == null ? 2.5 : percent(Number(parsed.lossPercent))
    };
  } catch {
    return null;
  }
}
