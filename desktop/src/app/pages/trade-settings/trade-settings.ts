import { Component, inject, signal } from '@angular/core';
import { TradeSettings } from '../../core/trade-settings';
import { currentUserId, readUserItem } from '../../core/user-store';

@Component({
  selector: 'app-trade-settings',
  templateUrl: './trade-settings.html'
})
export class TradeSettingsPage {
  readonly trade = inject(TradeSettings);
  readonly note = signal<string | null>(null);

  close(): void {
    window.goldm?.closeWindow();
  }

  setLotSize(event: Event): void {
    this.trade.setLotSize(numberFrom(event));
    this.note.set(null);
  }

  async applyLot(): Promise<void> {
    const targets = lotCenters();
    if (targets.length === 0) {
      this.note.set('Mark Buy lot or Sell lot on Chrome first.');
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
