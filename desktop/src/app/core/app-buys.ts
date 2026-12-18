import { effect, inject, Injectable, signal } from '@angular/core';
import { SessionStore } from './session.store';
import { currentUserId, readUserItem, writeUserItem } from './user-store';

export interface AppBuy {
  token: string;
  symbol: string;
  qty: number;
}

@Injectable({ providedIn: 'root' })
export class AppBuys {
  private readonly session = inject(SessionStore);
  readonly rows = signal<AppBuy[]>([]);

  constructor() {
    effect(() => {
      this.session.user();
      this.rows.set(this.read());
    });
  }

  qtyFor(token: string): number {
    return this.rows().find((row) => row.token === token)?.qty ?? 0;
  }

  hasQty(): boolean {
    return this.rows().some((row) => row.qty > 0);
  }

  note(token: string, symbol: string, side: 'BUY' | 'SELL', qty: number): void {
    const amount = Math.max(0, Math.round(qty));
    if (!token || amount <= 0) return;
    const rows = this.read();
    const found = rows.find((row) => row.token === token);
    if (side === 'BUY') {
      if (found) {
        found.qty += amount;
        found.symbol = symbol || found.symbol;
      } else {
        rows.push({ token, symbol, qty: amount });
      }
    } else if (found) {
      found.qty = Math.max(0, found.qty - amount);
    }
    this.write(rows.filter((row) => row.qty > 0));
  }

  retainOpen(openTokens: Set<string>): void {
    this.write(this.read().filter((row) => openTokens.has(row.token)));
  }

  private read(): AppBuy[] {
    const raw = readUserItem(currentUserId(), 'app_buys');
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as AppBuy[];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((row) => !!row?.token && row.qty > 0);
    } catch {
      return [];
    }
  }

  private write(rows: AppBuy[]): void {
    writeUserItem(currentUserId(), 'app_buys', JSON.stringify(rows));
    this.rows.set(rows);
  }
}
