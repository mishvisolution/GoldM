import { Injectable, computed, signal } from '@angular/core';

export interface AlgoRound {
  at: string;
  buyPrice: number;
  sellPrice: number;
  profit: number;
  status: 'Hold' | 'Sold';
  scenario: string;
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
