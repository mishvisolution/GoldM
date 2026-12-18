export interface OpenLot {
  price: number;
  lots: number;
  at?: number;
}

export interface TradeWindow {
  profit: number;
  loss: number;
  minutes: number;
}

export type FilterStep = 'filter1' | 'filter2' | 'filter3' | 'exit';

export function filterStep(elapsedMs: number, windows: TradeWindow[]): FilterStep {
  const names: FilterStep[] = ['filter1', 'filter2', 'filter3'];
  let cursor = 0;
  for (let index = 0; index < names.length; index++) {
    const span = Math.max(0, windows[index]?.minutes ?? 0) * 60 * 1000;
    if (elapsedMs < cursor + span) return names[index];
    cursor += span;
  }
  return 'exit';
}

export function newBuysClosed(now = new Date()): boolean {
  const minutes = now.getHours() * 60 + now.getMinutes();
  return minutes >= 23 * 60 + 35 || minutes < 9 * 60;
}

export interface LotPlan {
  open: OpenLot | null;
  lastSell: number | null;
  realized: number;
  scenario: string;
}

export interface LotDecision {
  action: 'buy' | 'sell' | 'hold';
  price: number;
  lots: number;
  profit: number | null;
  badge: string;
  note: string;
  scenario: string;
  plan: LotPlan;
}

export interface LotScenario {
  code: string;
  title: string;
  detail: string;
}

export const LOT_SCENARIOS: LotScenario[] = [
  { code: 'S1', title: 'First sell price', detail: 'The first Sell price is saved. No buy, because there is no earlier Sell price.' },
  { code: 'S2', title: 'Sell not rising', detail: 'Sell price is unchanged or lower than the last Sell price. The market is not starting up, so no buy.' },
  { code: 'S3', title: 'Buy on rising sell', detail: 'Buy only when the Sell price is higher than the last Sell price. The 2.5% loss gap is not used for the buy.' },
  { code: 'S4', title: 'Hold inside the gap', detail: 'A lot is open. Hold while the profit is under the profit gap and the loss is under the loss gap.' },
  { code: 'S5', title: 'Sell at the loss gap', detail: 'A lot is open and the loss from the Buy price reaches the loss gap. Sell the lot.' },
  { code: 'S6', title: 'Book a profit', detail: 'A lot is open and the profit from the Buy price reaches the profit gap. Sell the lot and book the profit.' },
  { code: 'S7', title: 'No lot size', detail: 'Sell price is rising, but lot size is empty. No buy.' },
  { code: 'S0', title: 'No usable quote', detail: 'Buy or Sell is missing, or Buy is not above Sell.' }
];

export function emptyPlan(): LotPlan {
  return { open: null, lastSell: null, realized: 0, scenario: 'S1' };
}

export function decideLot(plan: LotPlan, buy: number, sell: number, lots: number, profitPercent = 2.5, lossPercent = 2.5, exitNow = false): LotDecision {
  if (!(buy > 0) || !(sell > 0) || !(buy > sell)) {
    return result(plan, 'hold', 0, 0, null, 'S0', 'Waiting for a normal Buy and Sell quote.', plan.lastSell);
  }

  const previous = plan.lastSell;

  if (plan.open && exitNow) {
    const profit = round((sell - plan.open.price) * plan.open.lots);
    return result(
      plan,
      'sell',
      sell,
      plan.open.lots,
      profit,
      'S6',
      `The three filters are finished. Sell at the current price ${round(sell)}.`,
      sell,
      round(plan.realized + profit)
    );
  }

  if (plan.open) {
    const profit = round((sell - plan.open.price) * plan.open.lots);
    const change = plan.open.price > 0 ? (sell - plan.open.price) / plan.open.price : 0;
    const lossGap = Math.max(0, lossPercent) / 100;
    const profitGap = Math.max(0, profitPercent) / 100;
    if (-change >= lossGap) {
      return result(
        plan,
        'sell',
        sell,
        plan.open.lots,
        profit,
        'S5',
        `Loss is ${percent(-change)} from buy ${round(plan.open.price)}. The loss gap is ${lossPercent}%. Sell ${showLots(plan.open.lots)}.`,
        sell,
        round(plan.realized + profit)
      );
    }
    if (change >= profitGap) {
      return result(
        plan,
        'sell',
        sell,
        plan.open.lots,
        profit,
        'S6',
        `Profit is ${percent(change)} from buy ${round(plan.open.price)}. The profit gap is ${profitPercent}%. Book the profit.`,
        sell,
        round(plan.realized + profit)
      );
    }
    const saved = previous == null ? 'Open lot resumed. ' : '';
    const move = previous == null
      ? `Sell price ${round(sell)} saved. `
      : sell > previous
        ? `Sell price rose to ${round(sell)}. `
        : sell < previous
          ? `Sell price fell to ${round(sell)}. `
          : `Sell price is unchanged at ${round(sell)}. `;
    return result(
      plan,
      'hold',
      sell,
      plan.open.lots,
      null,
      'S4',
      `${saved}${move}${profit > 0 ? `Profit is under ${profitPercent}%, so hold.` : `Loss is under ${lossPercent}%, so hold.`}`,
      sell
    );
  }

  if (previous == null) {
    return result(plan, 'hold', sell, 0, null, 'S1', `First Sell price ${round(sell)} saved. Waiting for it to rise.`, sell);
  }
  if (sell > previous && !(lots > 0)) {
    return result(plan, 'hold', sell, 0, null, 'S7', `Sell price rose from ${round(previous)} to ${round(sell)}. Set a lot size to buy.`, sell);
  }
  if (sell > previous && newBuysClosed()) {
    return result(plan, 'hold', sell, 0, null, 'S2', `Sell price rose from ${round(previous)} to ${round(sell)}. No new buy after 11:35 PM.`, sell);
  }
  if (sell > previous) {
    return result(
      plan,
      'buy',
      buy,
      lots,
      null,
      'S3',
      `Sell price rose from ${round(previous)} to ${round(sell)}. Buy ${showLots(lots)} lot at ${round(buy)}.`,
      sell,
      plan.realized,
      { price: buy, lots, at: Date.now() }
    );
  }
  return result(
    plan,
    'hold',
    sell,
    0,
    null,
    'S2',
    `Sell price ${round(sell)} is not above ${round(previous)}. No buy.`,
    sell
  );
}

function result(
  plan: LotPlan,
  action: LotDecision['action'],
  price: number,
  lots: number,
  profit: number | null,
  scenario: string,
  note: string,
  lastSell: number | null,
  realized = plan.realized,
  open: OpenLot | null = action === 'sell' ? null : plan.open
): LotDecision {
  return {
    action,
    price,
    lots,
    profit,
    badge: scenario,
    note: `${scenario}. ${note}`,
    scenario,
    plan: { open, lastSell, realized, scenario }
  };
}

function round(value: number): number {
  return Number(value.toFixed(4));
}

function showLots(value: number): string {
  return Number.isInteger(value) ? String(value) : String(round(value));
}

function percent(ratio: number): string {
  return `${(ratio * 100).toFixed(2)}%`;
}
