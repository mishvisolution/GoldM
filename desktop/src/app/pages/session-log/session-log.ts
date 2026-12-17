import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { TradeSettings } from '../../core/trade-settings';
import { currentUserId, readUserItem } from '../../core/user-store';

interface SessionRound {
  capturedAt: string;
  buyPrice: number;
  sellPrice: number;
  profit: number;
  status: 'Hold' | 'Sold';
  scenario: string;
}

interface SessionPlan {
  note: string;
  badge: string;
  realized: number;
  scenario: string;
  openBuy: number | null;
  markSell: number | null;
  openPnl: number | null;
}

@Component({
  selector: 'app-session-log',
  imports: [DatePipe, DecimalPipe],
  templateUrl: './session-log.html'
})
export class SessionLogPage implements OnInit, OnDestroy {
  readonly trade = inject(TradeSettings);
  readonly note = signal<string | null>(null);
  readonly rounds = signal<SessionRound[]>([]);
  readonly plan = signal<SessionPlan>({
    note: 'S1. Waiting for the first Sell price.',
    badge: 'S1',
    realized: 0,
    scenario: 'S1',
    openBuy: null,
    markSell: null,
    openPnl: null
  });
  readonly roundRows = computed(() => [...this.rounds()].sort((left, right) => {
    const leftHold = (left.status || 'Hold') === 'Hold';
    const rightHold = (right.status || 'Hold') === 'Hold';
    if (leftHold !== rightHold) return leftHold ? -1 : 1;
    return right.capturedAt.localeCompare(left.capturedAt);
  }));
  private timer = 0;

  ngOnInit(): void {
    this.load();
    this.timer = window.setInterval(() => this.load(), 1000);
    window.addEventListener('storage', this.onStorage);
  }

  ngOnDestroy(): void {
    window.clearInterval(this.timer);
    window.removeEventListener('storage', this.onStorage);
  }

  close(): void {
    window.goldm?.closeWindow();
  }

  setLotSize(event: Event): void {
    this.trade.setLotSize(numberFrom(event));
    this.note.set(null);
  }

  setProfit(event: Event): void {
    this.trade.setProfitPercent(numberFrom(event));
  }

  setLoss(event: Event): void {
    this.trade.setLossPercent(numberFrom(event));
  }

  async applyLot(): Promise<void> {
    const targets = lotCenters();
    if (targets.length === 0) {
      this.note.set('Mark Buy lot or Sell lot first.');
      return;
    }
    const size = this.trade.lotSize();
    if (!(size >= 0)) {
      this.note.set('Enter a lot size.');
      return;
    }
    this.note.set(null);
    for (const point of targets) {
      await window.goldm?.fillPoint(point.x, point.y, String(size));
    }
  }

  private readonly onStorage = (): void => this.load();

  private load(): void {
    try {
      const raw = readUserItem(currentUserId(), 'session');
      const parsed = raw ? JSON.parse(raw) as { rounds?: SessionRound[]; plan?: SessionPlan } : null;
      const rounds = Array.isArray(parsed?.rounds) ? parsed.rounds : [];
      this.rounds.set(rounds);
      if (parsed?.plan) this.plan.set({
        note: parsed.plan.note,
        badge: parsed.plan.badge,
        realized: parsed.plan.realized,
        scenario: parsed.plan.scenario,
        openBuy: parsed.plan.openBuy ?? null,
        markSell: parsed.plan.markSell ?? null,
        openPnl: parsed.plan.openPnl ?? null
      });
    } catch {
      this.rounds.set([]);
    }
  }
}

function numberFrom(event: Event): number {
  return Number((event.target as HTMLInputElement).value);
}

function lotCenters(): { x: number; y: number }[] {
  try {
    const raw = readUserItem(currentUserId(), 'extra_regions');
    if (!raw) return [];
    const parsed = JSON.parse(raw) as {
      buyLot?: { x: number; y: number; width: number; height: number };
      sellLot?: { x: number; y: number; width: number; height: number };
      lots?: { x: number; y: number; width: number; height: number };
    };
    return [parsed.buyLot ?? parsed.lots, parsed.sellLot]
      .filter((rect): rect is { x: number; y: number; width: number; height: number } => !!rect && rect.width >= 1 && rect.height >= 1)
      .map((rect) => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }));
  } catch {
    return [];
  }
}
