import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { effect, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AngelPosition, DepthQuote, PriceBar } from './angel.service';
import { API_BASE, errorMessage } from './api';
import { AuthService, KotakSettingsBody } from './auth.service';
import { Commodity, GoldMiniChain, GoldMiniContract } from './models';
import { SessionStore } from './session.store';

export interface KotakOrderSave {
  orderId: string;
  uniqueOrderId: string;
  symbol: string;
  token: string;
  exchange: string;
  side: string;
  orderType: string;
  product: string;
  quantity: number;
  filledQty: number;
  price: number;
  averagePrice: number;
  status: string;
  orderedAt: string;
  strike: number | null;
  optionType: string;
  expiry: string;
  lotSize: number | null;
  note: string;
}

export interface KotakFillSave {
  orderId: string;
  fillId: string;
  symbol: string;
  side: string;
  fillPrice: number;
  fillSize: number;
  filledAt: string;
}

interface KotakBookBody {
  stat?: string;
  data?: Record<string, unknown>[] | null;
  emsg?: string;
}

@Injectable({ providedIn: 'root' })
export class KotakService {
  readonly connected = signal(false);
  readonly status = signal('Signed out');
  readonly orderNote = signal<string | null>(null);
  readonly balance = signal<number | null>(null);
  readonly prices = signal<Record<string, number>>({});
  readonly books = signal<Record<string, DepthQuote>>({});
  readonly mobile = signal('');
  readonly ucc = signal('');
  readonly accessToken = signal('');
  readonly mpin = signal('');
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly sessionStore = inject(SessionStore);
  private profileUser: number | null = null;
  private loadTicket = 0;
  private historyWait: Promise<{ orders: KotakOrderSave[]; fills: KotakFillSave[] }> | null = null;
  private watchTokens: GoldMiniContract[] = [];
  private quoteTimer: number | null = null;
  private readonly ticks = new Map<string, { time: number; price: number }[]>();
  private readonly history = new Map<string, PriceBar[]>();

  constructor() {
    this.loadFor(this.sessionStore.user()?.userId ?? null);
    effect(() => this.loadFor(this.sessionStore.user()?.userId ?? null));
  }

  async saveDetails(mobile: string, ucc: string, accessToken: string, mpin: string): Promise<void> {
    this.mobile.set(mobile.trim());
    this.ucc.set(ucc.trim().toUpperCase());
    this.accessToken.set(accessToken.trim());
    this.mpin.set(mpin.trim());
    await this.auth.saveKotakSettings(this.details());
  }

  async connect(mobile: string, ucc: string, accessToken: string, mpin: string, totp: string): Promise<void> {
    await this.saveDetails(mobile, ucc, accessToken, mpin);
    this.status.set('Connecting');
    try {
      const session = await firstValueFrom(this.http.post<{ connected: boolean; status: string }>(`${API_BASE}/api/kotak/connect`, {
        ...this.details(),
        totp: totp.trim()
      }));
      this.connected.set(!!session.connected);
      this.status.set(session.status || 'Connected');
      void this.loadBalance();
      this.startQuotes();
    } catch (error) {
      this.connected.set(false);
      this.status.set('Signed out');
      throw new Error(errorMessage(error, 'Kotak Neo login failed.'));
    }
  }

  disconnect(): void {
    this.markSignedOut();
    void firstValueFrom(this.http.post(`${API_BASE}/api/kotak/disconnect`, {})).catch(() => undefined);
  }

  private markSignedOut(): void {
    this.connected.set(false);
    this.status.set('Signed out');
    this.balance.set(null);
    this.orderNote.set(null);
    this.prices.set({});
    this.books.set({});
    this.stopQuotes();
  }

  commodities(): Promise<Commodity[]> {
    return firstValueFrom(this.http.get<Commodity[]>(`${API_BASE}/api/kotak/commodities`)).catch((error) => {
      throw new Error(errorMessage(error, 'The Kotak Neo commodity list could not be loaded.'));
    });
  }

  chain(name: string): Promise<GoldMiniChain> {
    return firstValueFrom(this.http.get<GoldMiniChain>(`${API_BASE}/api/kotak/chain`, { params: { name } })).catch((error) => {
      throw new Error(errorMessage(error, 'The Kotak Neo option chain could not be loaded.'));
    });
  }

  watch(contracts: GoldMiniContract[]): void {
    this.watchTokens = contracts;
    if (this.connected()) void this.pullQuotes();
  }

  candles(token: string): PriceBar[] {
    const bars = new Map<number, PriceBar>();
    for (const bar of this.history.get(token) ?? []) bars.set(bar.time, { ...bar });
    for (const bar of this.tickBars(token)) {
      const current = bars.get(bar.time);
      if (!current) bars.set(bar.time, { ...bar });
      else {
        current.high = Math.max(current.high, bar.high);
        current.low = Math.min(current.low, bar.low);
        current.close = bar.close;
      }
    }
    return [...bars.values()].sort((left, right) => left.time - right.time);
  }

  rememberCandles(token: string, bars: PriceBar[]): void {
    this.history.set(token, bars.filter((bar) => bar.time > 0 && bar.close > 0));
  }

  async loadCandles(token: string): Promise<PriceBar[]> {
    const rows = await firstValueFrom(this.http.get<PriceBar[]>(`${API_BASE}/api/kotak/candles`, { params: { token } })).catch((error) => {
      throw new Error(errorMessage(error, 'Kotak Neo candles could not be loaded.'));
    });
    const bars = (Array.isArray(rows) ? rows : []).filter((bar) => bar && bar.time > 0 && bar.close > 0);
    if (bars.length) this.rememberCandles(token, bars);
    return this.candles(token);
  }

  private tickBars(token: string): PriceBar[] {
    const rows = this.ticks.get(token) ?? [];
    const buckets = new Map<number, PriceBar>();
    for (const tick of rows) {
      const time = Math.floor(tick.time / 300) * 300;
      const bar = buckets.get(time);
      if (!bar) buckets.set(time, { time, open: tick.price, high: tick.price, low: tick.price, close: tick.price });
      else {
        bar.high = Math.max(bar.high, tick.price);
        bar.low = Math.min(bar.low, tick.price);
        bar.close = tick.price;
      }
    }
    return [...buckets.values()].sort((left, right) => left.time - right.time);
  }

  async orderHistory(): Promise<{ orders: KotakOrderSave[]; fills: KotakFillSave[] }> {
    if (this.historyWait) return this.historyWait;
    this.historyWait = this.readOrderHistory().finally(() => {
      this.historyWait = null;
    });
    return this.historyWait;
  }

  async positions(): Promise<AngelPosition[]> {
    if (!this.connected()) throw new Error('Connect to Kotak Neo on Market first.');
    const body = await this.getBook('/api/kotak/positions');
    return rowsOf(body).map(mapPosition).sort((left, right) => {
      const open = Number(right.netQty !== 0) - Number(left.netQty !== 0);
      return open || left.symbol.localeCompare(right.symbol);
    });
  }

  async quotes(symbols: string, quoteType = 'all'): Promise<unknown> {
    if (!this.connected()) throw new Error('Connect to Kotak Neo first.');
    try {
      return await firstValueFrom(this.http.get(`${API_BASE}/api/kotak/quotes`, {
        params: { symbols, quoteType }
      }));
    } catch (error) {
      throw new Error(errorMessage(error, 'Kotak Neo quotes could not be loaded.'));
    }
  }

  async placeOrder(contract: GoldMiniContract, side: 'BUY' | 'SELL', lots: number): Promise<void> {
    const quantity = Math.max(1, Math.round(lots)) * Math.max(1, contract.lotSize);
    const confirmed = window.confirm(
      `${side} ${contract.symbol} as a market order, ${Math.max(1, Math.round(lots))} lot (${quantity} units)? This is sent to Kotak Neo.`
    );
    if (!confirmed) return;
    await this.sendOrder('mcx_fo', contract.symbol, side, quantity);
  }

  async sendContract(contract: GoldMiniContract, side: 'BUY' | 'SELL', lots: number): Promise<number | null> {
    const quantity = Math.max(1, Math.round(lots)) * Math.max(1, contract.lotSize);
    await this.sendOrder('mcx_fo', contract.symbol, side, quantity);
    const book = this.books()[contract.token];
    const quote = side === 'BUY' ? book?.buy : book?.sell;
    const price = this.prices()[contract.token] ?? quote ?? null;
    return price != null && price > 0 ? price : null;
  }

  async sendOrder(exchange: string, symbol: string, side: 'BUY' | 'SELL', quantity: number, product = 'NRML'): Promise<string> {
    if (!this.connected()) throw new Error('Connect to Kotak Neo first.');
    try {
      const body = await firstValueFrom(this.http.post<{ nOrdNo?: string }>(`${API_BASE}/api/kotak/order`, {
        exchange,
        symbol,
        side,
        product,
        orderType: 'MKT',
        quantity: String(Math.max(1, Math.round(quantity))),
        price: '0',
        triggerPrice: '0'
      }));
      const orderId = (body.nOrdNo || '').trim();
      this.orderNote.set(orderId ? `${side} sent. Order ${orderId}.` : `${side} sent.`);
      return orderId;
    } catch (error) {
      throw new Error(errorMessage(error, 'The Kotak Neo order could not be sent.'));
    }
  }

  async sellPosition(row: AngelPosition, units: number): Promise<void> {
    const quantity = Math.max(1, Math.round(units));
    const confirmed = window.confirm(`SELL ${row.symbol}, ${quantity} units? This is sent to Kotak Neo.`);
    if (!confirmed) return;
    await this.sendOrder(segmentOf(row.exchange), row.symbol, 'SELL', quantity, row.product || 'NRML');
  }

  async loadBalance(): Promise<void> {
    if (!this.connected()) {
      this.balance.set(null);
      return;
    }
    try {
      const body = await firstValueFrom(this.http.get<Record<string, unknown>>(`${API_BASE}/api/kotak/limits`));
      const cash = Number(body['Net'] ?? body['net'] ?? body['availablecash'] ?? body['AvailableCash']);
      this.balance.set(Number.isFinite(cash) ? cash : null);
    } catch {
      this.balance.set(null);
    }
  }

  private loadFor(userId: number | null): void {
    if (userId === this.profileUser) return;
    if (this.profileUser != null || this.connected()) this.disconnect();
    this.profileUser = userId;
    this.orderNote.set(null);
    if (userId == null) {
      this.mobile.set('');
      this.ucc.set('');
      this.accessToken.set('');
      this.mpin.set('');
      return;
    }
    const ticket = ++this.loadTicket;
    void this.readStored().then((stored) => {
      if (ticket !== this.loadTicket || this.profileUser !== userId) return;
      this.mobile.set(stored.mobile);
      this.ucc.set(stored.ucc);
      this.accessToken.set(stored.accessToken);
      this.mpin.set(stored.mpin);
    });
    void this.restoreSession(ticket, userId);
  }

  private async restoreSession(ticket: number, userId: number): Promise<void> {
    try {
      const session = await firstValueFrom(this.http.get<{ connected: boolean; status: string }>(`${API_BASE}/api/kotak/session`));
      if (ticket !== this.loadTicket || this.profileUser !== userId) return;
      this.connected.set(!!session.connected);
      this.status.set(session.connected ? (session.status || 'Connected') : 'Signed out');
      if (session.connected) {
        void this.loadBalance();
        this.startQuotes();
      }
    } catch (error) {
      if (ticket !== this.loadTicket || this.profileUser !== userId) return;
      if (kotakSessionMiss(error)) this.markSignedOut();
      else {
        this.connected.set(false);
        this.status.set('Signed out');
      }
    }
  }

  private async readStored(): Promise<KotakSettingsBody> {
    try {
      return await this.auth.kotakSettings();
    } catch {
      return { mobile: '', ucc: '', accessToken: '', mpin: '' };
    }
  }

  private details(): KotakSettingsBody {
    return {
      mobile: this.mobile(),
      ucc: this.ucc(),
      accessToken: this.accessToken(),
      mpin: this.mpin()
    };
  }

  private async readOrderHistory(): Promise<{ orders: KotakOrderSave[]; fills: KotakFillSave[] }> {
    if (!this.connected()) throw new Error('Connect to Kotak Neo first.');
    const orderBody = await this.getBook('/api/kotak/orders');
    const tradeBody = await this.getBook('/api/kotak/trades');
    return {
      orders: rowsOf(orderBody).map(mapOrder).filter((row): row is KotakOrderSave => !!row),
      fills: rowsOf(tradeBody).map(mapFill).filter((row): row is KotakFillSave => !!row)
    };
  }

  private startQuotes(): void {
    if (this.quoteTimer != null) return;
    this.quoteTimer = window.setInterval(() => void this.pullQuotes(), 2000);
    void this.pullQuotes();
  }

  private stopQuotes(): void {
    if (this.quoteTimer != null) window.clearInterval(this.quoteTimer);
    this.quoteTimer = null;
  }

  private async pullQuotes(): Promise<void> {
    if (!this.connected() || this.watchTokens.length === 0) return;
    const prices: Record<string, number> = { ...this.prices() };
    const books: Record<string, DepthQuote> = { ...this.books() };
    const now = Math.floor(Date.now() / 1000);
    try {
      for (let index = 0; index < this.watchTokens.length; index += 40) {
        const batch = this.watchTokens.slice(index, index + 40);
        const symbols = batch.map((contract) => `mcx_fo|${contract.token}`).join(',');
        try {
          const body = await firstValueFrom(this.http.get<unknown>(`${API_BASE}/api/kotak/quotes`, {
            params: { symbols, quoteType: 'all' }
          }));
          const rows = Array.isArray(body) ? body : Array.isArray((body as { data?: unknown }).data) ? (body as { data: unknown[] }).data : [];
          for (const row of rows) {
            if (!row || typeof row !== 'object') continue;
            const item = row as Record<string, unknown>;
            const token = String(item['exchange_token'] ?? item['instrument_token'] ?? '').trim();
            if (!token) continue;
            const ltp = Number(item['ltp']);
            if (Number.isFinite(ltp) && ltp > 0) {
              prices[token] = ltp;
              const history = this.ticks.get(token) ?? [];
              history.push({ time: now, price: ltp });
              this.ticks.set(token, history.filter((tick) => now - tick.time <= 86400));
            }
            const depth = item['depth'] as { buy?: { price?: string | number }[]; sell?: { price?: string | number }[] } | undefined;
            books[token] = {
              buy: bestAsk(depth?.sell),
              sell: bestBid(depth?.buy)
            };
          }
        } catch (error) {
          if (kotakSessionMiss(error)) {
            this.markSignedOut();
            return;
          }
          // Keep the quotes already read. The next poll retries this batch.
        }
      }
      this.prices.set(prices);
      this.books.set(books);
    } catch {
      // The next quote poll retries. A single miss does not sign the session out.
    }
  }

  private async getBook(path: string): Promise<KotakBookBody> {
    try {
      return await firstValueFrom(this.http.get<KotakBookBody>(`${API_BASE}${path}`));
    } catch (error) {
      throw new Error(errorMessage(error, 'Kotak Neo could not be reached.'));
    }
  }
}

function bestBid(levels?: { price?: string | number }[]): number | null {
  let best = 0;
  for (const level of levels ?? []) {
    const price = Number(level?.price);
    if (Number.isFinite(price) && price > best) best = price;
  }
  return best > 0 ? best : null;
}

function bestAsk(levels?: { price?: string | number }[]): number | null {
  let best = 0;
  for (const level of levels ?? []) {
    const price = Number(level?.price);
    if (Number.isFinite(price) && price > 0 && (best === 0 || price < best)) best = price;
  }
  return best > 0 ? best : null;
}

function rowsOf(body: KotakBookBody): Record<string, unknown>[] {
  return Array.isArray(body.data) ? body.data : [];
}

function mapOrder(row: Record<string, unknown>): KotakOrderSave | null {
  const orderId = text(row['nOrdNo']);
  const symbol = text(row['trdSym']);
  const side = sideOf(row['trnsTp']);
  if (!orderId || !symbol || !side) return null;
  const strike = Number(row['stkPrc']);
  const lotSize = Number(row['lotSz']);
  return {
    orderId,
    uniqueOrderId: text(row['exOrdId']),
    symbol,
    token: text(row['tok']),
    exchange: text(row['exSeg']),
    side,
    orderType: text(row['prcTp']),
    product: text(row['prod']),
    quantity: money(row['qty']),
    filledQty: money(row['fldQty']),
    price: money(row['prc']),
    averagePrice: money(row['avgPrc']),
    status: text(row['ordSt'] || row['stat']),
    orderedAt: kotakStamp(text(row['ordDtTm'] || row['exCfmTm'] || row['hsUpTm'])),
    strike: Number.isFinite(strike) && strike > 0 ? strike : null,
    optionType: text(row['optTp']).replace(/-/g, '').trim(),
    expiry: text(row['expDt'] === 'NA' ? '' : row['expDt']),
    lotSize: Number.isFinite(lotSize) && lotSize > 0 ? lotSize : null,
    note: text(row['rejRsn'] === '--' ? '' : row['rejRsn'])
  };
}

function mapFill(row: Record<string, unknown>): KotakFillSave | null {
  const orderId = text(row['nOrdNo']);
  const fillId = text(row['flId'] || row['exOrdId']);
  const symbol = text(row['trdSym']);
  const side = sideOf(row['trnsTp']);
  const fillPrice = money(row['avgPrc']);
  const fillSize = money(row['fldQty']);
  if (!orderId || !fillId || !symbol || !side || !(fillPrice > 0) || !(fillSize > 0)) return null;
  return {
    orderId,
    fillId,
    symbol,
    side,
    fillPrice,
    fillSize,
    filledAt: fillStamp(text(row['flDt']), text(row['flTm'] || row['exTm']))
  };
}

function mapPosition(row: Record<string, unknown>): AngelPosition {
  const buyQty = money(row['flBuyQty']) + money(row['cfBuyQty']);
  const sellQty = money(row['flSellQty']) + money(row['cfSellQty']);
  const buyAmount = money(row['buyAmt']) + money(row['cfBuyAmt']);
  const sellAmount = money(row['sellAmt']) + money(row['cfSellAmt']);
  const netQty = row['qty'] == null || row['qty'] === '' ? buyQty - sellQty : money(row['qty']);
  const buyAvg = buyQty > 0 ? buyAmount / buyQty : 0;
  const sellAvg = sellQty > 0 ? sellAmount / sellQty : 0;
  const realised = Math.min(buyQty, sellQty) * (sellAvg - buyAvg);
  const ltp = money(row['ltp']);
  const unrealised = netQty === 0 || !(ltp > 0) ? 0 : netQty * (ltp - (netQty > 0 ? buyAvg : sellAvg));
  const strike = Number(row['stkPrc']);
  return {
    symbol: text(row['trdSym']) || '—',
    exchange: text(row['exSeg']) || '—',
    product: text(row['prod']) || '—',
    instrument: text(row['it'] || row['optTp']) || '—',
    expiry: text(row['expDt'] === 'NA' ? '' : row['expDt']) || '—',
    strike: Number.isFinite(strike) && strike > 0 ? strike : null,
    optionType: text(row['optTp']).replace(/-/g, '').trim() || '—',
    token: text(row['tok'] || row['trdSym']),
    lotSize: money(row['lotSz']),
    netQty,
    buyQty,
    sellQty,
    cfBuyQty: money(row['cfBuyQty']),
    cfSellQty: money(row['cfSellQty']),
    buyAvg,
    sellAvg,
    netAvg: netQty > 0 ? buyAvg : sellAvg,
    ltp,
    buyAmount,
    sellAmount,
    netValue: buyAmount - sellAmount,
    realised,
    unrealised,
    pnl: realised + unrealised
  };
}

function sideOf(value: unknown): string {
  const side = text(value).toUpperCase();
  if (side === 'B' || side === 'BUY') return 'BUY';
  if (side === 'S' || side === 'SELL') return 'SELL';
  return '';
}

function segmentOf(exchange: string): string {
  const value = exchange.trim().toLowerCase();
  if (value === 'mcx' || value === 'mcx_fo') return 'mcx_fo';
  if (value === 'nfo' || value === 'nse_fo') return 'nse_fo';
  return value || 'mcx_fo';
}

function kotakStamp(value: string): string {
  const match = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(value.trim());
  if (!match) {
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : new Date().toISOString();
  }
  const month = monthIndex(match[2]);
  if (month < 0) return new Date().toISOString();
  const date = new Date(Number(match[3]), month, Number(match[1]), Number(match[4] || 0), Number(match[5] || 0), Number(match[6] || 0));
  return date.toISOString();
}

function fillStamp(day: string, time: string): string {
  const datePart = kotakStamp(day.includes(':') ? day : `${day} ${time}`.trim());
  if (day && time && !day.includes(':')) {
    const match = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(day.trim());
    const clock = /^(\d{2}):(\d{2})(?::(\d{2}))?/.exec(time.trim());
    if (match && clock) {
      const month = monthIndex(match[2]);
      if (month >= 0) {
        return new Date(Number(match[3]), month, Number(match[1]), Number(clock[1]), Number(clock[2]), Number(clock[3] || 0)).toISOString();
      }
    }
  }
  return datePart;
}

function monthIndex(value: string): number {
  return ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(value.slice(0, 3).toLowerCase());
}

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function money(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function kotakSessionMiss(error: unknown): boolean {
  if (!(error instanceof HttpErrorResponse)) return false;
  if (error.status !== 401 && error.status !== 409) return false;
  const message = error.error && typeof error.error === 'object' ? error.error.message : null;
  return typeof message === 'string' && message.includes('Connect to Kotak Neo first');
}
