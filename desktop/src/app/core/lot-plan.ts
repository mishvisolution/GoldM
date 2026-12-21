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
  sellHistory: number[];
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
  buySell?: number | null;
  buyWindow?: number[];
}

export interface LotScenario {
  code: string;
  title: string;
  detail: string;
}

export const SELL_WINDOW = 15;

export const LOT_SCENARIOS: LotScenario[] = [
  { code: 'S1', title: 'First sell price', detail: 'The first Sell price is saved. No buy, because there is no earlier Sell price.' },
  { code: 'S2', title: 'Sell not rising', detail: 'Sell price is unchanged or lower than the last Sell price. The market is not starting up, so no buy.' },
  { code: 'S3', title: 'Buy on rising sell', detail: 'Buy when the Sell price is higher than the last Sell price, and the 15 Sell prices saved before that buy are getting up.' },
  { code: 'S4', title: 'Hold inside the gap', detail: 'A lot is open. Hold while the profit is under the profit gap and the loss is under the loss gap.' },
  { code: 'S5', title: 'Sell at the loss gap', detail: 'A lot is open and the loss from the Buy price reaches the loss gap. Sell the lot.' },
  { code: 'S6', title: 'Book a profit', detail: 'A lot is open and the profit from the Buy price reaches the profit gap. Sell the lot and book the profit.' },
  { code: 'S7', title: 'No lot size', detail: 'Sell price is rising, but lot size is empty. No buy.' },
  { code: 'S8', title: 'Sell window not rising', detail: 'Fewer than 15 Sell prices are saved before a buy, or those 15 Sell prices are falling or flat. No buy.' },
  { code: 'S0', title: 'No usable quote', detail: 'Buy or Sell is missing, or Buy is not above Sell.' }
];

export function emptyPlan(): LotPlan {
  return { open: null, lastSell: null, realized: 0, scenario: 'S1', sellHistory: [] };
}

export function normalizePlan(plan: LotPlan): LotPlan {
  return {
    open: plan.open ?? null,
    lastSell: plan.lastSell ?? null,
    realized: plan.realized ?? 0,
    scenario: plan.scenario || 'S1',
    sellHistory: sellWindow(plan)
  };
}

export function logSell(plan: LotPlan, sell: number | null | undefined): LotPlan {
  const current = normalizePlan(plan);
  if (!(typeof sell === 'number' && Number.isFinite(sell) && sell > 0)) return current;
  return { ...current, sellHistory: rememberSell(current.sellHistory, sell) };
}

export function decideLot(plan: LotPlan, buy: number, sell: number, lots: number, profitPercent = 2.5, lossPercent = 2.5, exitNow = false): LotDecision {
  const current = normalizePlan(plan);
  if (!(buy > 0) || !(sell > 0) || !(buy > sell)) {
    const history = sell > 0 ? rememberSell(current.sellHistory, sell) : current.sellHistory;
    return result(current, 'hold', 0, 0, null, 'S0', 'Waiting for a normal Buy and Sell quote.', current.lastSell, current.realized, current.open, history);
  }

  const prior = sellWindow(current);
  const history = rememberSell(prior, sell);
  const previous = current.lastSell;

  if (current.open && exitNow) {
    const profit = round((sell - current.open.price) * current.open.lots);
    return result(
      current,
      'sell',
      sell,
      current.open.lots,
      profit,
      'S6',
      `The three filters are finished. Sell at the current price ${round(sell)}.`,
      sell,
      round(current.realized + profit),
      null,
      history
    );
  }

  if (current.open) {
    const profit = round((sell - current.open.price) * current.open.lots);
    const change = current.open.price > 0 ? (sell - current.open.price) / current.open.price : 0;
    const lossGap = Math.max(0, lossPercent) / 100;
    const profitGap = Math.max(0, profitPercent) / 100;
    if (-change >= lossGap) {
      return result(
        current,
        'sell',
        sell,
        current.open.lots,
        profit,
        'S5',
        `Loss is ${percent(-change)} from buy ${round(current.open.price)}. The loss gap is ${lossPercent}%. Sell ${showLots(current.open.lots)}.`,
        sell,
        round(current.realized + profit),
        null,
        history
      );
    }
    if (change >= profitGap) {
      return result(
        current,
        'sell',
        sell,
        current.open.lots,
        profit,
        'S6',
        `Profit is ${percent(change)} from buy ${round(current.open.price)}. The profit gap is ${profitPercent}%. Book the profit.`,
        sell,
        round(current.realized + profit),
        null,
        history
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
      current,
      'hold',
      sell,
      current.open.lots,
      null,
      'S4',
      `${saved}${move}${profit > 0 ? `Profit is under ${profitPercent}%, so hold.` : `Loss is under ${lossPercent}%, so hold.`}`,
      sell,
      current.realized,
      current.open,
      history
    );
  }

  if (previous == null) {
    return result(current, 'hold', sell, 0, null, 'S1', `First Sell price ${round(sell)} saved. Waiting for 15 Sell prices.`, sell, current.realized, null, history);
  }
  if (prior.length < SELL_WINDOW) {
    return result(
      current,
      'hold',
      sell,
      0,
      null,
      'S8',
      `Saved ${history.length} of ${SELL_WINDOW} Sell prices. Waiting before a buy.`,
      sell,
      current.realized,
      null,
      history
    );
  }
  if (sell > previous && !marketUp(prior)) {
    const move = marketFalling(prior)
      ? `fell from ${round(prior[0])} to ${round(prior[prior.length - 1])}`
      : `stayed at ${round(prior[0])}`;
    return result(
      current,
      'hold',
      sell,
      0,
      null,
      'S8',
      `Sell price rose from ${round(previous)} to ${round(sell)}. The 15 Sell prices before this buy ${move}. Market is not getting up. No buy.`,
      sell,
      current.realized,
      null,
      history
    );
  }
  if (sell > previous && !(lots > 0)) {
    return result(current, 'hold', sell, 0, null, 'S7', `Sell price rose from ${round(previous)} to ${round(sell)}. Set a lot size to buy.`, sell, current.realized, null, history);
  }
  if (sell > previous && newBuysClosed()) {
    return result(current, 'hold', sell, 0, null, 'S2', `Sell price rose from ${round(previous)} to ${round(sell)}. No new buy after 11:35 PM.`, sell, current.realized, null, history);
  }
  if (sell > previous) {
    return result(
      current,
      'buy',
      buy,
      lots,
      null,
      'S3',
      `Sell price rose from ${round(previous)} to ${round(sell)}. The 15 Sell prices before this buy rose from ${round(prior[0])} to ${round(prior[prior.length - 1])}. Buy ${showLots(lots)} lot at ${round(buy)} on Sell ${round(sell)}.`,
      sell,
      current.realized,
      { price: buy, lots, at: Date.now() },
      history,
      sell,
      prior
    );
  }
  return result(
    current,
    'hold',
    sell,
    0,
    null,
    'S2',
    `Sell price ${round(sell)} is not above ${round(previous)}. No buy.`,
    sell,
    current.realized,
    null,
    history
  );
}

function sellWindow(plan: LotPlan): number[] {
  const prices = Array.isArray(plan.sellHistory)
    ? plan.sellHistory.filter((price) => typeof price === 'number' && Number.isFinite(price) && price > 0)
    : [];
  return fifoSellPrices(prices);
}

export function fifoSellPrices(history: number[], sell?: number): number[] {
  const next = history.filter((price) => typeof price === 'number' && Number.isFinite(price) && price > 0);
  if (typeof sell === 'number' && Number.isFinite(sell) && sell > 0 && next.at(-1) !== sell) next.push(sell);
  while (next.length > SELL_WINDOW) next.shift();
  return next.slice(-SELL_WINDOW);
}

function rememberSell(history: number[], sell: number): number[] {
  return fifoSellPrices(history, sell);
}

export function marketFalling(history: number[]): boolean {
  return history.length >= SELL_WINDOW && history[history.length - 1] < history[0];
}

export function marketUp(history: number[]): boolean {
  return history.length >= SELL_WINDOW && history[history.length - 1] > history[0];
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
  open: OpenLot | null = action === 'sell' ? null : plan.open,
  sellHistory = plan.sellHistory,
  buySell: number | null = null,
  buyWindow: number[] = []
): LotDecision {
  return {
    action,
    price,
    lots,
    profit,
    badge: scenario,
    note: `${scenario}. ${note}`,
    scenario,
    plan: { open, lastSell, realized, scenario, sellHistory },
    buySell,
    buyWindow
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
