import { Injectable, computed, signal } from '@angular/core';

export interface AlgoRound {
  at: string;
  closedAt?: string;
  buyPrice: number;
  sellPrice: number;
  buySellPrice?: number;
  buySells?: number[];
  buySellsLong?: number[];
  profit: number;
  status: 'Hold' | 'Sold';
  scenario: string;
}

export function tradeOpenFor(round: AlgoRound, now: number): string {
  const start = Date.parse(round.at);
  if (!Number.isFinite(start)) return '—';
  const end = round.status === 'Hold' ? now : Date.parse(round.closedAt ?? '');
  if (!Number.isFinite(end) || end < start) return '—';
  const total = Math.max(0, Math.floor((end - start) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

export interface AlgoView {
  scenario: string;
  note: string;
  realized: number;
}

@Injectable({ providedIn: 'root' })
export class StrikePlan {
  readonly rounds = signal<AlgoRound[]>([]);
  readonly view = signal<AlgoView>({
    scenario: 'S1',
    note: 'S1. Waiting for the first Sell price.',
    realized: 0
  });
  readonly roundRows = computed(() => [...this.rounds()].sort((left, right) => {
    if ((left.status === 'Hold') !== (right.status === 'Hold')) return left.status === 'Hold' ? -1 : 1;
    return right.at.localeCompare(left.at);
  }));
}
