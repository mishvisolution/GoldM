export interface OpenLot {
  price: number;
  lots: number;
  at?: number;
  profitReady?: boolean;
  trailPercent?: number | null;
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
  lastExitSell: number | null;
  realized: number;
  scenario: string;
  sellHistory: number[];
  buys: number;
  losses: number;
  wide: boolean;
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
  buyWindowLong?: number[];
}

export interface LotScenario {
  code: string;
  title: string;
  detail: string;
}

export const SELL_WINDOW = 15;
export const SELL_KEEP = 30;
export const SELL_LONG = 50;
export const SELL_STORE = 50;
export const SELL_MIN = 2;
export const SELL_MAX = 200;

export interface SellWindows {
  first: number;
  later: number;
  afterLoss: number;
}

export const DEFAULT_SELL_WINDOWS: SellWindows = {
  first: SELL_WINDOW,
  later: SELL_KEEP,
  afterLoss: SELL_LONG
};

let activeSellWindows: SellWindows = { ...DEFAULT_SELL_WINDOWS };

export function cleanSellCount(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(SELL_MAX, Math.max(SELL_MIN, Math.round(value)));
}

export function cleanSellWindows(windows?: Partial<SellWindows> | null): SellWindows {
  return {
    first: cleanSellCount(Number(windows?.first), SELL_WINDOW),
    later: cleanSellCount(Number(windows?.later), SELL_KEEP),
    afterLoss: cleanSellCount(Number(windows?.afterLoss), SELL_LONG)
  };
}

export function sellStoreOf(windows: SellWindows = activeSellWindows): number {
  const clean = cleanSellWindows(windows);
  return Math.max(clean.first, clean.later, clean.afterLoss);
}

export function useSellWindows(windows: SellWindows): SellWindows {
  activeSellWindows = cleanSellWindows(windows);
  return activeSellWindows;
}

export function currentSellWindows(): SellWindows {
  return { ...activeSellWindows };
}

export const LOT_SCENARIOS: LotScenario[] = [
  { code: 'S1', title: 'First sell price', detail: 'The first Sell price is saved. No buy, because there is no earlier Sell price.' },
  { code: 'S2', title: 'Sell not rising', detail: 'Sell price is unchanged or lower than the last Sell price. The market is not starting up, so no buy.' },
  { code: 'S3', title: 'Buy on rising sell', detail: 'Buy when the Sell price is higher than the last Sell price. The first buy, later buys, and buys after 2 losses in a row use the Sell counts in Trade settings. Those prices must be getting up and still at their high.' },
  { code: 'S4', title: 'Hold inside the gap', detail: 'A lot is open. Hold while the profit is under the profit gap and the loss is under the loss gap. After the profit gap is reached, a Sell drop still holds if profit stays above that gap, and that lot then uses a new floor of current profit minus 0.25.' },
  { code: 'S5', title: 'Sell at the loss gap', detail: 'A lot is open and the loss from the Buy price reaches the loss gap. Sell the lot.' },
  { code: 'S6', title: 'Book a profit', detail: 'A lot is open and profit is above the original profit gap but below that lot’s new profit floor, or Sell dropped back to the original profit gap. Sell the lot and book the profit.' },
  { code: 'S7', title: 'No lot size', detail: 'Sell price is rising, but lot size is empty. No buy.' },
  { code: 'S8', title: 'Sell window not rising', detail: 'The first buy, later buys, and buys after 2 losses in a row wait for the Sell counts in Trade settings. No buy if those prices are falling, flat, or holding below their high. After a profitable sell, no new buy while Sell is still above that sell price. After a loss, a rising jump can buy again.' },
  { code: 'S0', title: 'No usable quote', detail: 'Buy or Sell is missing, or Buy is not above Sell.' }
];

export function emptyPlan(): LotPlan {
  return { open: null, lastSell: null, lastExitSell: null, realized: 0, scenario: 'S1', sellHistory: [], buys: 0, losses: 0, wide: false };
}

export function normalizePlan(plan: LotPlan, store = sellStoreOf()): LotPlan {
  return {
    open: plan.open ? { ...plan.open, profitReady: plan.open.profitReady === true, trailPercent: trailOf(plan.open.trailPercent) } : null,
    lastSell: plan.lastSell ?? null,
    lastExitSell: plan.lastExitSell ?? null,
    realized: plan.realized ?? 0,
    scenario: plan.scenario || 'S1',
    sellHistory: sellWindow(plan, store),
    buys: buyCount(plan),
    losses: lossCount(plan),
    wide: plan.wide === true || lossCount(plan) >= 2
  };
}

export function logSell(plan: LotPlan, sell: number | null | undefined, store = sellStoreOf()): LotPlan {
  const current = normalizePlan(plan, store);
  if (!(typeof sell === 'number' && Number.isFinite(sell) && sell > 0)) return current;
  return { ...current, sellHistory: rememberSell(current.sellHistory, sell, store) };
}

export function decideLot(plan: LotPlan, buy: number, sell: number, lots: number, profitPercent = 2.5, lossPercent = 2.5, exitNow = false, windows: SellWindows = activeSellWindows, markSell?: number | null): LotDecision {
  const clean = cleanSellWindows(windows);
  const store = sellStoreOf(clean);
  const current = normalizePlan(plan, store);
  if (!(buy > 0) || !(sell > 0) || !(buy > sell)) {
    const history = sell > 0 ? rememberSell(current.sellHistory, sell, store) : current.sellHistory;
    return result(current, 'hold', 0, 0, null, 'S0', 'Waiting for a normal Buy and Sell quote.', current.lastSell, current.realized, current.open, history);
  }

  const prior = sellWindow(current, store);
  const history = rememberSell(prior, sell, store);
  const previous = current.lastSell;
  const marked = typeof markSell === 'number' && Number.isFinite(markSell) ? markSell : sell;

  if (current.open && exitNow) {
    const profit = round((marked - current.open.price) * current.open.lots);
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
    const profit = round((marked - current.open.price) * current.open.lots);
    const change = current.open.price > 0 ? (marked - current.open.price) / current.open.price : 0;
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
        `Loss is ${percent(-change)} after charges from buy ${round(current.open.price)}. The loss gap is ${lossPercent}%. Sell ${showLots(current.open.lots)}.`,
        sell,
        round(current.realized + profit),
        null,
        history
      );
    }
    const ready = current.open.profitReady === true || change >= profitGap;
    const changePct = change * 100;
    const trail = trailOf(current.open.trailPercent);
    if (ready && trail != null && changePct < trail) {
      return result(
        current,
        'sell',
        sell,
        current.open.lots,
        profit,
        'S6',
        changePct > profitPercent
          ? `Profit is ${percent(change)} after charges, above ${profitPercent}% and below the lot floor ${round(trail)}%. Sell ${showLots(current.open.lots)}.`
          : `Profit is ${percent(change)} after charges, below the lot floor ${round(trail)}% and the ${profitPercent}% profit gap. Sell ${showLots(current.open.lots)}.`,
        sell,
        round(current.realized + profit),
        null,
        history
      );
    }
    if (ready && previous != null && sell < previous) {
      if (changePct > profitPercent) {
        const nextTrail = Math.max(trail ?? 0, round(changePct - 0.25));
        const openLot = { ...current.open, profitReady: true, trailPercent: nextTrail };
        return result(
          current,
          'hold',
          sell,
          current.open.lots,
          null,
          'S4',
          `Sell fell from ${round(previous)} to ${round(sell)}. Profit is ${percent(change)} after charges, still above ${profitPercent}%. Hold. This lot now checks ${round(nextTrail)}%.`,
          sell,
          current.realized,
          openLot,
          history
        );
      }
      return result(
        current,
        'sell',
        sell,
        current.open.lots,
        profit,
        'S6',
        `Profit gap ${profitPercent}% after charges was reached. Sell fell from ${round(previous)} to ${round(sell)} and profit is ${percent(change)}. Book the profit.`,
        sell,
        round(current.realized + profit),
        null,
        history
      );
    }
    const openLot = ready ? { ...current.open, profitReady: true, trailPercent: trail } : current.open;
    const saved = previous == null ? 'Open lot resumed. ' : '';
    const move = previous == null
      ? `Sell price ${round(sell)} saved. `
      : sell > previous
        ? `Sell price rose to ${round(sell)}. `
        : sell < previous
          ? `Sell price fell to ${round(sell)}. `
          : `Sell price is unchanged at ${round(sell)}. `;
    const holdNote = ready
      ? trail != null
        ? `Profit is ${percent(change)} after charges from buy ${round(current.open.price)}. This lot checks ${round(trail)}%. Hold while profit stays at or above that floor.`
        : `Profit is ${percent(change)} after charges from buy ${round(current.open.price)}. The profit gap is ${profitPercent}%. Hold until Sell drops.`
      : profit > 0
        ? `Profit after charges is under ${profitPercent}%, so hold.`
        : `Loss after charges is under ${lossPercent}%, so hold.`;
    return result(
      current,
      'hold',
      sell,
      current.open.lots,
      null,
      'S4',
      `${saved}${move}${holdNote}`,
      sell,
      current.realized,
      openLot,
      history
    );
  }

  if (previous == null) {
    return result(current, 'hold', sell, 0, null, 'S1', `First Sell price ${round(sell)} saved. Waiting for ${clean.first} Sell prices.`, sell, current.realized, null, history);
  }
  const need = sellNeed(current, clean);
  if (prior.length < need) {
    return result(
      current,
      'hold',
      sell,
      0,
      null,
      'S8',
      `Saved ${history.length} of ${need} Sell prices. Waiting before a buy.`,
      sell,
      current.realized,
      null,
      history
    );
  }
  const short = prior.slice(-clean.first);
  const window = prior.slice(-need);
  if (sell > previous && !marketUp(window, need)) {
    return result(
      current,
      'hold',
      sell,
      0,
      null,
      'S8',
      `Sell price rose from ${round(previous)} to ${round(sell)}. The ${need} Sell prices before this buy ${windowMove(window)}. Market is not getting up. No buy.`,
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
  if (sell > previous && current.lastExitSell != null && sell > current.lastExitSell) {
    return result(
      current,
      'hold',
      sell,
      0,
      null,
      'S8',
      `Sell price ${round(sell)} is above the last sell ${round(current.lastExitSell)}. Waiting for a lower price before the next buy.`,
      sell,
      current.realized,
      null,
      history
    );
  }
  if (sell > previous) {
    return result(
      current,
      'buy',
      buy,
      lots,
      null,
      'S3',
      `Sell price rose from ${round(previous)} to ${round(sell)}. The ${need} Sell prices before this buy rose from ${round(window[0])} to ${round(window[window.length - 1])} and stayed at the high. Buy ${showLots(lots)} lot at ${round(buy)} on Sell ${round(sell)}.`,
      sell,
      current.realized,
      { price: buy, lots, at: Date.now() },
      history,
      sell,
      short,
      window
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

function buyCount(plan: LotPlan): number {
  if (typeof plan.buys === 'number' && Number.isFinite(plan.buys) && plan.buys > 0) return Math.floor(plan.buys);
  return plan.open || plan.realized ? 1 : 0;
}

function lossCount(plan: LotPlan): number {
  if (typeof plan.losses === 'number' && Number.isFinite(plan.losses) && plan.losses > 0) return Math.floor(plan.losses);
  return 0;
}

export function sellNeed(plan: LotPlan, windows: SellWindows = activeSellWindows): number {
  const clean = cleanSellWindows(windows);
  if ((plan.buys ?? 0) < 1) return clean.first;
  return plan.wide || (plan.losses ?? 0) >= 2 ? clean.afterLoss : clean.later;
}

export function sellKeepSize(plan: LotPlan, windows: SellWindows = activeSellWindows): number {
  const clean = cleanSellWindows(windows);
  return plan.wide || (plan.losses ?? 0) >= 2 ? clean.afterLoss : clean.later;
}

export function afterTrade(plan: LotPlan, profit: number): { losses: number; wide: boolean } {
  const losses = lossCount(plan);
  const wide = plan.wide === true || losses >= 2;
  if (profit > 0) return { losses: 0, wide: false };
  if (profit < 0) {
    const next = losses + 1;
    return { losses: next, wide: wide || next >= 2 };
  }
  return { losses: 0, wide };
}

function sellWindow(plan: LotPlan, store = sellStoreOf()): number[] {
  const prices = Array.isArray(plan.sellHistory)
    ? plan.sellHistory.filter((price) => typeof price === 'number' && Number.isFinite(price) && price > 0)
    : [];
  return fifoSellPrices(prices, undefined, store);
}

export function fifoSellPrices(history: number[], sell?: number, store = sellStoreOf()): number[] {
  const next = history.filter((price) => typeof price === 'number' && Number.isFinite(price) && price > 0);
  if (typeof sell === 'number' && Number.isFinite(sell) && sell > 0 && next.at(-1) !== sell) next.push(sell);
  const keep = Math.max(SELL_MIN, store);
  while (next.length > keep) next.shift();
  return next.slice(-keep);
}

export function sellTail(history: number[], window = SELL_WINDOW, store = sellStoreOf()): number[] {
  return fifoSellPrices(history, undefined, store).slice(-window);
}

function rememberSell(history: number[], sell: number, store = sellStoreOf()): number[] {
  return fifoSellPrices(history, sell, store);
}

export function marketFalling(history: number[], window = SELL_WINDOW): boolean {
  const prices = history.slice(-window);
  return prices.length >= window && prices[prices.length - 1] < prices[0];
}

export function marketUp(history: number[], window = SELL_WINDOW): boolean {
  const prices = history.slice(-window);
  if (prices.length < window) return false;
  const newest = prices[prices.length - 1];
  return newest > prices[0] && newest >= Math.max(...prices);
}

function windowMove(prices: number[]): string {
  const newest = prices[prices.length - 1];
  const high = Math.max(...prices);
  if (newest < prices[0]) return `fell from ${round(prices[0])} to ${round(newest)}`;
  if (newest < high) return `held below the high ${round(high)}, last Sell ${round(newest)}`;
  return `stayed at ${round(prices[0])}`;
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
  buyWindow: number[] = [],
  buyWindowLong: number[] = []
): LotDecision {
  return {
    action,
    price,
    lots,
    profit,
    badge: scenario,
    note: `${scenario}. ${note}`,
    scenario,
    plan: {
      open,
      lastSell,
      lastExitSell: action === 'sell' ? ((profit ?? 0) > 0 ? lastSell : null) : plan.lastExitSell ?? null,
      realized,
      scenario,
      sellHistory,
      buys: action === 'buy' ? plan.buys + 1 : plan.buys,
      ...(action === 'sell' ? afterTrade(plan, profit ?? 0) : { losses: plan.losses, wide: plan.wide })
    },
    buySell,
    buyWindow,
    buyWindowLong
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

function trailOf(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
