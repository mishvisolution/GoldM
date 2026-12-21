import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AlgoRound } from './strike-plan';
import { AngelFillSave, AngelOrderSave, AngelService } from './angel.service';
import { KotakFillSave, KotakOrderSave, KotakService } from './kotak.service';
import { API_BASE } from './api';
import { AngelFillRow, AngelOrderRow, GoldMiniContract, MarketLotSave, ReportSide, TradeReport } from './models';
import { currentUserId } from './user-store';

@Injectable({ providedIn: 'root' })
export class ReportService {
  private readonly http = inject(HttpClient);
  private readonly angel = inject(AngelService);
  private readonly kotak = inject(KotakService);
  private readonly sent = new Map<string, string>();
  private readonly soldAt = new Map<string, string>();
  private chain: Promise<void> = Promise.resolve();

  load(from: Date, to: Date, platform?: 'Angel' | 'Kotak'): Promise<TradeReport> {
    const params: Record<string, string> = { from: from.toISOString(), to: to.toISOString() };
    if (platform) params['platform'] = platform;
    return firstValueFrom(this.http.get<TradeReport>(`${API_BASE}/api/report`, { params }));
  }

  rememberRounds(expiry: string, strike: number, side: 'CE' | 'PE', contract: GoldMiniContract, rounds: AlgoRound[], live: boolean, stampSold = true, platform: 'Angel' | 'Kotak' = 'Angel', lots = 1): void {
    for (const round of rounds) {
      if (!round?.at || !(round.buyPrice > 0)) continue;
      const sold = round.status === 'Sold';
      const key = tradeKey(platform, expiry, strike, side, round.at, round.buyPrice);
      if (sold && stampSold && !this.soldAt.has(key)) this.soldAt.set(key, new Date().toISOString());
      const body: MarketLotSave = {
        clientKey: key,
        symbol: contract.symbol,
        token: contract.token,
        expiry,
        strike,
        side,
        lots: lots > 0 ? lots : 1,
        lotSize: contract.lotSize || 1,
        boughtAt: round.at,
        soldAt: sold ? (this.soldAt.get(key) ?? round.closedAt ?? round.at) : null,
        buyPrice: round.buyPrice,
        sellPrice: round.sellPrice > 0 ? round.sellPrice : null,
        profit: Number.isFinite(round.profit) ? round.profit : null,
        status: sold ? 'Sold' : 'Hold',
        scenario: round.scenario || '',
        live,
        platform
      };
      this.queue(body);
    }
  }

  saveBook(platform: 'Angel' | 'Kotak', orders: AngelOrderSave[] | KotakOrderSave[], fills: AngelFillSave[] | KotakFillSave[]): Promise<void> {
    return firstValueFrom(this.http.put<void>(`${API_BASE}/api/report/book`, { orders, fills }, { params: { platform } })).then(() => undefined);
  }

  async importLocalRounds(): Promise<void> {
    const userId = currentUserId();
    if (userId == null) return;
    const root = `goldm_u_${userId}_`;
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(root)) continue;
      const name = key.slice(root.length);
      const kotak = name.startsWith('kotak_strike_');
      const parsed = kotak ? parseKotakKey(name.slice('kotak_strike_'.length)) : parseStrikeKey(name.startsWith('strike_') ? name.slice('strike_'.length) : '');
      if (!parsed) continue;
      try {
        const value = JSON.parse(localStorage.getItem(key) || '') as { rounds?: AlgoRound[]; token?: string };
        if (!Array.isArray(value.rounds)) continue;
        const contract: GoldMiniContract = {
          token: value.token || '',
          symbol: kotak ? `${parsed.commodity} ${parsed.expiry} ${parsed.side} ${parsed.strike}` : `${parsed.side} ${parsed.strike}`,
          expiry: parsed.expiry,
          strike: parsed.strike,
          lotSize: 1,
          right: parsed.side
        };
        this.rememberRounds(parsed.expiry, parsed.strike, parsed.side, contract, value.rounds, false, false, kotak ? 'Kotak' : 'Angel');
      } catch {
        // A damaged local board is skipped. The saved report rows stay.
      }
    }
    await this.chain;
  }

  async loadAngel(from: Date, to: Date): Promise<{ totals: ReportSide; orders: AngelOrderRow[]; fills: AngelFillRow[] }> {
    const book = await this.angel.orderHistory();
    await this.saveBook('Angel', book.orders, book.fills).catch(() => undefined);
    const start = from.getTime();
    const end = to.getTime();
    const orders = book.orders
      .filter((order) => inRange(order.orderedAt, start, end))
      .map((order) => ({
        orderId: order.orderId,
        symbol: order.symbol,
        exchange: order.exchange,
        side: order.side,
        orderType: order.orderType,
        product: order.product,
        quantity: order.quantity,
        filledQty: order.filledQty,
        price: order.price,
        averagePrice: order.averagePrice,
        status: order.status,
        orderedAt: order.orderedAt,
        strike: order.strike,
        optionType: order.optionType,
        expiry: order.expiry,
        note: order.note
      }))
      .sort((left, right) => right.orderedAt.localeCompare(left.orderedAt));
    const fills = matchFills(book.fills, start, end);
    const totals = totalsOf(fills.map((fill) => fill.profit));
    totals.count = orders.length;
    return { totals, orders, fills };
  }

  async loadKotak(from: Date, to: Date): Promise<{ totals: ReportSide; orders: AngelOrderRow[]; fills: AngelFillRow[] }> {
    const book = await this.kotak.orderHistory();
    await this.saveBook('Kotak', book.orders, book.fills).catch(() => undefined);
    const start = from.getTime();
    const end = to.getTime();
    const orders = book.orders
      .filter((order) => inRange(order.orderedAt, start, end))
      .map((order) => ({
        orderId: order.orderId,
        symbol: order.symbol,
        exchange: order.exchange,
        side: order.side,
        orderType: order.orderType,
        product: order.product,
        quantity: order.quantity,
        filledQty: order.filledQty,
        price: order.price,
        averagePrice: order.averagePrice,
        status: order.status,
        orderedAt: order.orderedAt,
        strike: order.strike,
        optionType: order.optionType,
        expiry: order.expiry,
        note: order.note
      }))
      .sort((left, right) => right.orderedAt.localeCompare(left.orderedAt));
    const fills = matchFills(book.fills, start, end);
    const totals = totalsOf(fills.map((fill) => fill.profit));
    totals.count = orders.length;
    return { totals, orders, fills };
  }

  private queue(body: MarketLotSave): void {
    const stamp = `${body.status}|${body.sellPrice}|${body.profit}|${body.scenario}|${body.live}`;
    if (this.sent.get(body.clientKey) === stamp) return;
    this.sent.set(body.clientKey, stamp);
    this.chain = this.chain.catch(() => undefined).then(() => firstValueFrom(this.http.put(`${API_BASE}/api/report/lots`, body))).then(() => undefined).catch((error) => {
      this.sent.delete(body.clientKey);
      throw error;
    });
  }
}

function tradeKey(platform: string, expiry: string, strike: number, side: string, at: string, buyPrice: number): string {
  const body = clientKey(expiry, strike, side, at, buyPrice);
  return platform === 'Angel' ? body : `${platform}|${body}`.slice(0, 80);
}

function clientKey(expiry: string, strike: number, side: string, at: string, buyPrice: number): string {
  const stamp = at.replace(/[^0-9]/g, '').slice(0, 17);
  return `${expiry}|${strike}|${side}|${stamp}|${buyPrice}`.slice(0, 80);
}

function parseStrikeKey(value: string): { commodity: string; expiry: string; strike: number; side: 'CE' | 'PE' } | null {
  const match = /^([^_]+)_(\d+)_(CE|PE)$/.exec(value);
  if (!match) return null;
  return { commodity: '', expiry: match[1], strike: Number(match[2]), side: match[3] as 'CE' | 'PE' };
}

function parseKotakKey(value: string): { commodity: string; expiry: string; strike: number; side: 'CE' | 'PE' } | null {
  const match = /^([^_]+)_([^_]+)_(\d+)_(CE|PE)$/.exec(value);
  if (!match) return null;
  return { commodity: match[1], expiry: match[2], strike: Number(match[3]), side: match[4] as 'CE' | 'PE' };
}

function inRange(value: string, start: number, end: number): boolean {
  const time = new Date(value).getTime();
  return Number.isFinite(time) && time >= start && time < end;
}

function matchFills(fills: { orderId: string; fillId: string; symbol: string; side: string; fillPrice: number; fillSize: number; filledAt: string }[], start: number, end: number): AngelFillRow[] {
  const open = new Map<string, { price: number; qty: number }[]>();
  const rows: AngelFillRow[] = [];
  const ordered = [...fills].sort((left, right) => left.filledAt.localeCompare(right.filledAt) || left.fillId.localeCompare(right.fillId));
  for (const fill of ordered) {
    let profit: number | null = null;
    const key = fill.symbol.toUpperCase();
    if (fill.side === 'BUY') {
      const queue = open.get(key) ?? [];
      queue.push({ price: fill.fillPrice, qty: fill.fillSize });
      open.set(key, queue);
    } else if (fill.side === 'SELL') {
      const queue = open.get(key) ?? [];
      let left = fill.fillSize;
      let realized = 0;
      let matched = 0;
      while (left > 0 && queue.length > 0) {
        const buy = queue[0];
        const take = Math.min(left, buy.qty);
        realized += (fill.fillPrice - buy.price) * take;
        matched += take;
        left -= take;
        buy.qty -= take;
        if (buy.qty <= 0) queue.shift();
      }
      if (matched > 0) profit = Math.round(realized * 10000) / 10000;
    }
    if (inRange(fill.filledAt, start, end)) {
      rows.push({ ...fill, profit });
    }
  }
  return rows.reverse();
}

function totalsOf(values: (number | null)[]): ReportSide {
  let profit = 0;
  let loss = 0;
  for (const value of values) {
    if (value != null && value > 0) profit += value;
    else if (value != null && value < 0) loss += value;
  }
  return {
    profit: Math.round(profit * 10000) / 10000,
    loss: Math.round(loss * 10000) / 10000,
    net: Math.round((profit + loss) * 10000) / 10000,
    count: values.length
  };
}
