import { LotTrade } from './models';

export interface DayReport {
  key: string;
  label: string;
  profit: number;
  count: number;
  trades: LotTrade[];
}

export function todayKey(now = new Date()): string {
  return localDay(now.toISOString());
}

export function groupByDay(trades: LotTrade[]): DayReport[] {
  const groups = new Map<string, LotTrade[]>();
  for (const trade of trades) {
    const key = localDay(trade.soldAt ?? trade.boughtAt);
    const rows = groups.get(key) ?? [];
    rows.push(trade);
    groups.set(key, rows);
  }
  return [...groups.entries()]
    .sort((left, right) => right[0].localeCompare(left[0]))
    .map(([key, rows]) => ({
      key,
      label: new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }),
      profit: round(rows.reduce((sum, trade) => sum + (trade.profit ?? 0), 0)),
      count: rows.length,
      trades: [...rows].sort((left, right) => {
        const leftHold = (left.status || (left.soldAt ? 'Sold' : 'Hold')) === 'Hold';
        const rightHold = (right.status || (right.soldAt ? 'Sold' : 'Hold')) === 'Hold';
        if (leftHold !== rightHold) return leftHold ? -1 : 1;
        return (right.soldAt ?? right.boughtAt).localeCompare(left.soldAt ?? left.boughtAt);
      })
    }));
}

export function sumProfit(trades: LotTrade[]): number {
  return round(trades.reduce((sum, trade) => sum + (trade.profit ?? 0), 0));
}

function localDay(value: string): string {
  const date = new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function round(value: number): number {
  return Number(value.toFixed(4));
}
