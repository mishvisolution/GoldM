import { PriceBar } from './angel.service';
import { GoldMiniContract, GoldNewsItem, GoldmReportRow } from './models';

export interface AiQuote {
  token: string;
  last: number | null;
  buy: number | null;
  sell: number | null;
}

export interface AiAppRead {
  name: string;
  connected: boolean;
  detail: string;
}

export interface AiRow {
  id: string;
  side: 'CE' | 'PE';
  strike: number;
  symbol: string;
  token: string;
  lotSize: number;
  tradeIn: string;
  tradeOut: string;
  tradeInAt: string;
  foundAt: string;
  confidence: number;
  bias: string;
  source: string;
  preferred: boolean;
}

export interface AiSuggestion {
  side: 'CE' | 'PE' | 'Wait';
  strike: number | null;
  expiry: string;
  symbol: string;
  tradeIn: string;
  tradeOut: string;
  tradeInAt: string;
  tradeOutAt: string;
  confidence: number;
  bias: string;
  reasons: string[];
}

const BULL = ['rise', 'rises', 'rising', 'rally', 'surge', 'jump', 'high', 'record', 'demand', 'safe haven', 'weak dollar', 'rate cut', 'inflation', 'war', 'tension'];
const BEAR = ['fall', 'falls', 'falling', 'drop', 'decline', 'slump', 'low', 'strong dollar', 'rate hike', 'profit booking', 'selloff', 'sell-off'];

export function newsScore(items: GoldNewsItem[]): { score: number; reasons: string[] } {
  let score = 0;
  const reasons: string[] = [];
  for (const item of items.slice(0, 10)) {
    const text = item.title.toLowerCase();
    const up = BULL.some((word) => text.includes(word));
    const down = BEAR.some((word) => text.includes(word));
    if (up && !down) {
      score += 1;
      reasons.push(`${item.source}: ${item.title}`);
    } else if (down && !up) {
      score -= 1;
      reasons.push(`${item.source}: ${item.title}`);
    }
  }
  return { score, reasons: reasons.slice(0, 4) };
}

export function candleScore(bars: PriceBar[]): { score: number; detail: string } {
  const closes = bars.slice(-8).map((bar) => bar.close).filter((price) => price > 0);
  if (closes.length < 3) return { score: 0, detail: 'Not enough 5-minute candles yet.' };
  const first = closes[0];
  const last = closes[closes.length - 1];
  const change = ((last - first) / first) * 100;
  if (change >= 0.15) return { score: 2, detail: `Gold Mini future rose ${change.toFixed(2)}% over the last ${closes.length} candles.` };
  if (change <= -0.15) return { score: -2, detail: `Gold Mini future fell ${Math.abs(change).toFixed(2)}% over the last ${closes.length} candles.` };
  return { score: 0, detail: `Gold Mini future is nearly flat, ${change.toFixed(2)}% over the last ${closes.length} candles.` };
}

export function reportScore(rows: GoldmReportRow[]): { score: number; detail: string } {
  const gold = rows.filter((row) => (row.symbol || '').toUpperCase().includes('GOLDM') && row.profit != null);
  if (gold.length === 0) return { score: 0, detail: 'No closed Gold Mini trades in the recent report.' };
  const ce = gold.filter((row) => row.side === 'CE');
  const pe = gold.filter((row) => row.side === 'PE');
  const ceNet = ce.reduce((sum, row) => sum + (row.profit ?? 0), 0);
  const peNet = pe.reduce((sum, row) => sum + (row.profit ?? 0), 0);
  if (ceNet > peNet && ceNet > 0) return { score: 1, detail: `Recent Gold Mini Call trades netted ${ceNet.toFixed(2)}.` };
  if (peNet > ceNet && peNet > 0) return { score: -1, detail: `Recent Gold Mini Put trades netted ${peNet.toFixed(2)}.` };
  return { score: 0, detail: 'Recent Gold Mini trades do not favour Call or Put.' };
}

export function nextExpiry(options: GoldMiniContract[]): string {
  const expiries = [...new Set(options.map((option) => option.expiry))];
  return expiries.sort((left, right) => expiryTime(left) - expiryTime(right))[0] ?? '';
}

export function atmStrike(options: GoldMiniContract[], expiry: string, futurePrice: number | null): number | null {
  const strikes = [...new Set(options.filter((option) => option.expiry === expiry).map((option) => option.strike))].sort((a, b) => a - b);
  if (strikes.length === 0) return null;
  if (futurePrice == null || !(futurePrice > 0)) return strikes[Math.floor(strikes.length / 2)] ?? null;
  return strikes.reduce((best, strike) => Math.abs(strike - futurePrice) < Math.abs(best - futurePrice) ? strike : best, strikes[0]);
}

export function suggestRows(input: {
  expiry: string;
  options: GoldMiniContract[];
  futurePrice: number | null;
  news: { score: number; reasons: string[] };
  market: { score: number; detail: string };
  report: { score: number; detail: string };
  platforms?: string[];
}): AiRow[] {
  const strike = atmStrike(input.options, input.expiry, input.futurePrice);
  if (strike == null || !input.expiry) return [];
  const score = input.news.score + input.market.score + input.report.score;
  const preferred: 'CE' | 'PE' = score >= 0 ? 'CE' : 'PE';
  const newsSource = input.news.reasons[0]?.split(':')[0]?.trim() || 'Gold Mini market';
  const source = [...(input.platforms ?? []), newsSource].filter(Boolean).join(' · ');
  const now = new Date();
  const tradeInAt = mcxOpen(now) ? nextSlot(now, 5) : nextOpen(now);
  const tradeOutAt = new Date(tradeInAt.getTime() + 20 * 60 * 1000);
  const foundAt = stamp(now);
  const nearby = nearbyStrikes(input.options, input.expiry, strike);
  const rows: AiRow[] = [];
  for (const value of nearby) {
    for (const side of ['CE', 'PE'] as const) {
      const contract = input.options.find((option) => option.expiry === input.expiry && option.strike === value && option.right === side);
      if (!contract) continue;
      const distance = Math.abs(value - strike);
      const favoured = side === preferred;
      const confidence = Math.max(38, Math.min(86, 70 - distance / 100 + (favoured ? Math.abs(score) * 6 : -8)));
      rows.push({
        id: `${contract.token}:${side}:${tradeInAt.toISOString()}:${source}`,
        side,
        strike: value,
        symbol: contract.symbol,
        token: contract.token,
        lotSize: contract.lotSize || 1,
        tradeIn: stamp(tradeInAt),
        tradeOut: stamp(tradeOutAt),
        tradeInAt: tradeInAt.toISOString(),
        foundAt,
        confidence: Math.round(confidence),
        bias: favoured ? (side === 'CE' ? 'Call is preferred from this read.' : 'Put is preferred from this read.') : 'Opposite side of the current read.',
        source,
        preferred: favoured && distance === 0
      });
    }
  }
  return rows.sort((left, right) => Number(right.preferred) - Number(left.preferred) || right.confidence - left.confidence || left.strike - right.strike);
}

function nearbyStrikes(options: GoldMiniContract[], expiry: string, strike: number): number[] {
  const strikes = [...new Set(options.filter((option) => option.expiry === expiry).map((option) => option.strike))].sort((a, b) => a - b);
  const index = strikes.indexOf(strike);
  if (index < 0) return [strike];
  return strikes.slice(Math.max(0, index - 1), index + 2);
}

export function suggestTrade(input: {
  expiry: string;
  strike: number | null;
  call: GoldMiniContract | null;
  put: GoldMiniContract | null;
  news: { score: number; reasons: string[] };
  market: { score: number; detail: string };
  report: { score: number; detail: string };
  apps: AiAppRead[];
}): AiSuggestion {
  const score = input.news.score + input.market.score + input.report.score;
  const reasons = [
    input.market.detail,
    input.report.detail,
    ...input.apps.map((app) => `${app.name}: ${app.detail}`),
    ...input.news.reasons
  ];
  const now = new Date();
  const open = mcxOpen(now);
  const tradeInAt = open ? nextSlot(now, 5) : nextOpen(now);
  const tradeOutAt = new Date(tradeInAt.getTime() + 20 * 60 * 1000);
  if (!open && !sameDay(tradeInAt, now)) {
    reasons.unshift('MCX is closed. The next Gold Mini window starts at 9:00 AM.');
  }
  if (input.strike == null || !input.expiry) {
    return wait('Gold Mini option chain is not ready.', reasons, tradeInAt, tradeOutAt);
  }
  if (Math.abs(score) < 2) {
    return wait('Market, news, and recent trades do not agree on a Call or Put.', reasons, tradeInAt, tradeOutAt);
  }
  const side = score > 0 ? 'CE' : 'PE';
  const contract = side === 'CE' ? input.call : input.put;
  if (!contract) {
    return wait(`The ${side} contract for strike ${input.strike} is missing.`, reasons, tradeInAt, tradeOutAt);
  }
  const confidence = Math.min(86, 52 + Math.abs(score) * 8);
  return {
    side,
    strike: input.strike,
    expiry: input.expiry,
    symbol: contract.symbol,
    tradeIn: stamp(tradeInAt),
    tradeOut: stamp(tradeOutAt),
    tradeInAt: tradeInAt.toISOString(),
    tradeOutAt: tradeOutAt.toISOString(),
    confidence,
    bias: score > 0 ? 'Gold looks firmer, so the Call is preferred.' : 'Gold looks softer, so the Put is preferred.',
    reasons
  };
}

function wait(bias: string, reasons: string[], tradeInAt: Date, tradeOutAt: Date): AiSuggestion {
  return {
    side: 'Wait',
    strike: null,
    expiry: '',
    symbol: '',
    tradeIn: stamp(tradeInAt),
    tradeOut: stamp(tradeOutAt),
    tradeInAt: tradeInAt.toISOString(),
    tradeOutAt: tradeOutAt.toISOString(),
    confidence: 35,
    bias,
    reasons
  };
}

function mcxOpen(now: Date): boolean {
  const minutes = now.getHours() * 60 + now.getMinutes();
  return minutes >= 9 * 60 && minutes < 23 * 60 + 30;
}

function nextSlot(now: Date, minutes: number): Date {
  const next = new Date(now);
  next.setSeconds(0, 0);
  const extra = minutes - (next.getMinutes() % minutes);
  next.setMinutes(next.getMinutes() + (extra === minutes ? minutes : extra));
  return next;
}

function nextOpen(now: Date): Date {
  const next = new Date(now);
  if (now.getHours() * 60 + now.getMinutes() >= 23 * 60 + 30) next.setDate(next.getDate() + 1);
  next.setHours(9, 0, 0, 0);
  return next;
}

function sameDay(left: Date, right: Date): boolean {
  return left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate();
}

function stamp(value: Date): string {
  return value.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true });
}

function expiryTime(expiry: string): number {
  const parsed = Date.parse(expiry);
  return Number.isFinite(parsed) ? parsed : 0;
}
