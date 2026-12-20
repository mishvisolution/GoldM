import { effect, inject, Injectable, signal } from '@angular/core';
import { AppBuys } from './app-buys';
import { AuthService } from './auth.service';
import { GoldMiniContract } from './models';
import { SessionStore } from './session.store';
import { canUseLegacy } from './user-store';

const CLIENT_KEY = 'goldm_angel_client';
const API_KEY = 'goldm_angel_key';
const LOGIN_URL = 'https://apiconnect.angelone.in/rest/auth/angelbroking/user/v1/loginByPassword';
const QUOTE_URL = 'https://apiconnect.angelone.in/rest/secure/angelbroking/market/v1/quote/';
const ORDER_URL = 'https://apiconnect.angelone.in/rest/secure/angelbroking/order/v1/placeOrder';
const MODIFY_URL = 'https://apiconnect.angelone.in/rest/secure/angelbroking/order/v1/modifyOrder';
const ORDER_BOOK_URL = 'https://apiconnect.angelone.in/rest/secure/angelbroking/order/v1/getOrderBook';
const TRADE_BOOK_URL = 'https://apiconnect.angelone.in/rest/secure/angelbroking/order/v1/getTradeBook';
const POSITION_URL = 'https://apiconnect.angelone.in/rest/secure/angelbroking/order/v1/getPosition';
const RMS_URL = 'https://apiconnect.angelone.in/rest/secure/angelbroking/user/v1/getRMS';
const CANDLE_URL = 'https://apiconnect.angelone.in/rest/secure/angelbroking/historical/v1/getCandleData';
const SOCKET_URL = 'wss://smartapisocket.angelone.in/smart-stream';

export interface PriceBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface DepthQuote {
  buy: number | null;
  sell: number | null;
}

export interface AngelPosition {
  symbol: string;
  exchange: string;
  product: string;
  instrument: string;
  expiry: string;
  strike: number | null;
  optionType: string;
  token: string;
  lotSize: number;
  netQty: number;
  buyQty: number;
  sellQty: number;
  cfBuyQty: number;
  cfSellQty: number;
  buyAvg: number;
  sellAvg: number;
  netAvg: number;
  ltp: number;
  buyAmount: number;
  sellAmount: number;
  netValue: number;
  realised: number;
  unrealised: number;
  pnl: number;
}

export interface AngelHandoff {
  clientCode: string;
  apiKey: string;
  jwt: string;
  feedToken: string;
}

interface AngelSession {
  clientCode: string;
  apiKey: string;
  jwt: string;
  feedToken: string;
}

@Injectable({ providedIn: 'root' })
export class AngelService {
  readonly connected = signal(false);
  readonly live = signal(false);
  readonly status = signal('Signed out');
  readonly prices = signal<Record<string, number>>({});
  readonly books = signal<Record<string, DepthQuote>>({});
  readonly orderNote = signal<string | null>(null);
  readonly balance = signal<number | null>(null);
  private readonly sessionStore = inject(SessionStore);
  private readonly auth = inject(AuthService);
  private readonly appBuys = inject(AppBuys);
  readonly clientCode = signal('');
  readonly apiKey = signal('');
  readonly brokerPin = signal('');
  private profileUser: number | null = null;
  private loadTicket = 0;

  private session: AngelSession | null = null;
  private socket: WebSocket | null = null;
  private heartbeat: number | null = null;
  private refresh: number | null = null;
  private tokens: string[] = [];
  private depthTokens: string[] = [];
  private ltpSubscribed: string[] = [];
  private depthSubscribed: string[] = [];
  private paused = false;
  private lastQuoteAt = 0;
  private quoteChain: Promise<void> = Promise.resolve();
  private bookChain: Promise<void> = Promise.resolve();
  private readonly lastBookAt = new Map<string, number>();
  private historyWait: Promise<{ orders: AngelOrderSave[]; fills: AngelFillSave[] }> | null = null;
  private readonly tickAt = new Map<string, number>();
  private readonly resting = new Map<string, string>();

  constructor() {
    this.loadFor(this.sessionStore.user()?.userId ?? null);
    effect(() => this.loadFor(this.sessionStore.user()?.userId ?? null));
  }

  async saveDetails(clientCode: string, apiKey: string, pin: string): Promise<void> {
    this.clientCode.set(clientCode.trim());
    this.apiKey.set(apiKey.trim());
    this.brokerPin.set(pin.trim());
    await this.persist();
  }

  private loadFor(userId: number | null): void {
    if (userId === this.profileUser) return;
    if (this.profileUser != null || this.session) this.disconnect();
    this.profileUser = userId;
    this.orderNote.set(null);
    if (userId == null) {
      this.clientCode.set('');
      this.apiKey.set('');
      this.brokerPin.set('');
      return;
    }
    const ticket = ++this.loadTicket;
    void this.readStored(userId).then((stored) => {
      if (ticket !== this.loadTicket || this.profileUser !== userId) return;
      this.clientCode.set(stored.clientCode);
      this.apiKey.set(stored.apiKey);
      this.brokerPin.set(stored.pin);
    });
  }

  private async readStored(userId: number): Promise<{ clientCode: string; apiKey: string; pin: string }> {
    const local = this.localCopy(userId);
    try {
      const stored = await this.auth.angelSettings();
      if (stored.clientCode || stored.apiKey || stored.pin) {
        this.clearLocal(userId);
        return stored;
      }
    } catch {
      if (local.clientCode || local.apiKey || local.pin) return local;
      return { clientCode: '', apiKey: '', pin: '' };
    }
    if (local.clientCode || local.apiKey || local.pin) {
      this.clientCode.set(local.clientCode);
      this.apiKey.set(local.apiKey);
      this.brokerPin.set(local.pin);
      await this.persist();
      return { clientCode: this.clientCode(), apiKey: this.apiKey(), pin: this.brokerPin() };
    }
    return { clientCode: '', apiKey: '', pin: '' };
  }

  private localCopy(userId: number): { clientCode: string; apiKey: string; pin: string } {
    let stored = readAngel(localStorage.getItem(angelKey(userId)));
    if (!stored.clientCode && !stored.apiKey && !stored.pin && canUseLegacy(userId)) {
      stored = {
        clientCode: localStorage.getItem(CLIENT_KEY) ?? '',
        apiKey: localStorage.getItem(API_KEY) ?? '',
        pin: ''
      };
    }
    return stored;
  }

  private clearLocal(userId: number): void {
    localStorage.removeItem(angelKey(userId));
    if (canUseLegacy(userId)) {
      localStorage.removeItem(CLIENT_KEY);
      localStorage.removeItem(API_KEY);
    }
  }

  private async persist(): Promise<void> {
    const userId = this.profileUser;
    if (userId == null) return;
    await this.auth.saveAngelSettings({
      clientCode: this.clientCode(),
      apiKey: this.apiKey(),
      pin: this.brokerPin()
    });
    this.clearLocal(userId);
  }

  async connect(clientCode: string, apiKey: string, pin: string, totp: string): Promise<void> {
    await this.saveDetails(clientCode, apiKey, pin);
    this.status.set('Connecting');
    const body = await angelFetch<LoginBody>(LOGIN_URL, {
      method: 'POST',
      headers: headers(apiKey),
      body: JSON.stringify({
        clientcode: clientCode.trim(),
        password: pin,
        totp: totp.trim(),
        state: 'live'
      })
    });
    const data = body.data;
    if (!body.status || !data?.jwtToken || !data.feedToken) {
      throw new Error(body.message || 'Angel One rejected the login.');
    }
    this.session = {
      clientCode: clientCode.trim(),
      apiKey: apiKey.trim(),
      jwt: data.jwtToken.replace(/^Bearer\s+/i, ''),
      feedToken: data.feedToken
    };
    this.connected.set(true);
    this.status.set('Connected');
    this.paused = false;
    this.openSocket();
    void this.loadBalance();
  }

  watch(contracts: GoldMiniContract[], depth: string[] = []): void {
    this.tokens = contracts.map((contract) => contract.token);
    const known = new Set(this.tokens);
    this.depthTokens = [...new Set(depth.filter((token) => known.has(token)))];
    if (this.session && !this.paused) {
      this.replaceSubscription();
      this.enqueueQuote(async () => {
        await this.seedDepth();
        await this.seedQuotes();
      });
    }
  }

  focus(tokens: string[]): void {
    const known = new Set(this.tokens);
    const next = [...new Set(tokens.filter((token) => known.has(token)))];
    if (sameTokens(this.depthTokens, next)) return;
    const previous = this.depthTokens.slice();
    this.depthTokens = next;
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    const nextSet = new Set(next);
    const previousSet = new Set(previous);
    const leaving = previous.filter((token) => !nextSet.has(token));
    const entering = next.filter((token) => !previousSet.has(token));
    if (entering.length) this.sendTokens(entering, 0, 1);
    if (leaving.length) this.sendTokens(leaving, 0, 3);
    const back = leaving.filter((token) => known.has(token));
    if (back.length) this.sendTokens(back, 1, 1);
    if (entering.length) this.sendTokens(entering, 1, 3);
    const enteringSet = new Set(entering);
    this.ltpSubscribed = this.ltpSubscribed.filter((token) => !enteringSet.has(token));
    for (const token of back) {
      if (!this.ltpSubscribed.includes(token)) this.ltpSubscribed.push(token);
    }
    this.depthSubscribed = next.slice();
    this.enqueueQuote(() => this.seedDepth());
  }

  pause(): void {
    this.paused = true;
    this.closeSocket();
  }

  resume(): void {
    if (!this.session) return;
    this.paused = false;
    this.openSocket();
    this.enqueueQuote(async () => {
      await this.seedDepth();
      await this.seedQuotes();
    });
    void this.loadBalance();
  }

  snapshot(): AngelHandoff | null {
    if (!this.session) return null;
    return { ...this.session };
  }

  adopt(handoff: AngelHandoff): void {
    if (!handoff?.jwt || !handoff.feedToken) return;
    this.session = {
      clientCode: handoff.clientCode,
      apiKey: handoff.apiKey,
      jwt: handoff.jwt,
      feedToken: handoff.feedToken
    };
    this.clientCode.set(handoff.clientCode);
    this.apiKey.set(handoff.apiKey);
    this.connected.set(true);
    this.live.set(true);
    this.status.set('Live');
    this.paused = true;
  }

  ingest(prices: Record<string, number>, books: Record<string, DepthQuote>): void {
    if (prices && Object.keys(prices).length) this.prices.update((current) => ({ ...current, ...prices }));
    if (!books) return;
    const incoming = Object.entries(books).filter(([, book]) => book?.buy != null || book?.sell != null);
    if (!incoming.length) return;
    this.books.update((current) => ({ ...current, ...Object.fromEntries(incoming) }));
  }

  prime(token: string, price: number | null, buy: number | null, sell: number | null): void {
    if (!token) return;
    if (price != null && price > 0) this.prices.update((current) => ({ ...current, [token]: price }));
    if (buy != null || sell != null) this.books.update((current) => ({ ...current, [token]: { buy, sell } }));
  }

  disconnect(): void {
    this.session = null;
    this.paused = true;
    this.connected.set(false);
    this.live.set(false);
    this.status.set('Signed out');
    this.prices.set({});
    this.books.set({});
    this.tickAt.clear();
    this.tokens = [];
    this.depthTokens = [];
    this.balance.set(null);
    this.orderNote.set(null);
    this.closeSocket();
  }

  async loadBalance(): Promise<void> {
    const session = this.session;
    if (!session) {
      this.balance.set(null);
      return;
    }
    const body = await angelFetch<RmsBody>(RMS_URL, { headers: headers(session.apiKey, session.jwt) });
    const cash = Number(body.data?.availablecash);
    this.balance.set(Number.isFinite(cash) ? cash : null);
  }

  async candles(token: string): Promise<PriceBar[]> {
    const session = this.session;
    if (!session) throw new Error('Connect to Angel One to load the chart.');
    const to = new Date();
    const from = new Date(to.getTime() - 5 * 24 * 60 * 60 * 1000);
    const body = await angelFetch<CandleBody>(CANDLE_URL, {
      method: 'POST',
      headers: headers(session.apiKey, session.jwt),
      body: JSON.stringify({
        exchange: 'MCX',
        symboltoken: token,
        interval: 'FIVE_MINUTE',
        fromdate: clock(from),
        todate: clock(to)
      })
    });
    if (!body.status) throw new Error(body.message || 'The chart could not be loaded.');
    const bars = (body.data ?? []).map(toBar).filter((bar): bar is PriceBar => !!bar);
    bars.sort((left, right) => left.time - right.time);
    const unique = new Map<number, PriceBar>();
    for (const bar of bars) unique.set(bar.time, bar);
    return [...unique.values()];
  }

  async orderHistory(): Promise<{ orders: AngelOrderSave[]; fills: AngelFillSave[] }> {
    if (this.historyWait) return this.historyWait;
    this.historyWait = this.readOrderHistory().finally(() => {
      this.historyWait = null;
    });
    return this.historyWait;
  }

  private async readOrderHistory(): Promise<{ orders: AngelOrderSave[]; fills: AngelFillSave[] }> {
    const session = this.session;
    if (!session) throw new Error('Connect to Angel One on Market first.');
    const orderBody = await this.bookFetch<AngelOrderBookBody>(ORDER_BOOK_URL);
    const tradeBody = await this.bookFetch<TradeBookBody>(TRADE_BOOK_URL);
    if (orderBody.status === false && !/no data|no order/i.test(orderBody.message || '')) {
      throw new Error(orderBody.message || 'The Angel One order book could not be loaded.');
    }
    if (tradeBody.status === false && !/no data|no trade/i.test(tradeBody.message || '')) {
      throw new Error(tradeBody.message || 'The Angel One trade book could not be loaded.');
    }
    const rawOrders = Array.isArray(orderBody.data) ? orderBody.data : [];
    const rawFills = Array.isArray(tradeBody.data) ? tradeBody.data : [];
    const orders = rawOrders.map(mapOrder).filter((row): row is AngelOrderSave => !!row);
    const dayByOrder = new Map(orders.map((order) => [order.orderId, localDay(new Date(order.orderedAt))]));
    const bookDay = orders.length > 0 ? localDay(new Date(orders[0].orderedAt)) : localDay(new Date());
    return {
      orders,
      fills: rawFills.map((row) => mapFill(row, dayByOrder.get(String(row.orderid || '').trim()) || bookDay)).filter((row): row is AngelFillSave => !!row)
    };
  }

  private bookFetch<T>(url: string): Promise<T> {
    const session = this.session;
    if (!session) return Promise.reject(new Error('Connect to Angel One first.'));
    const run = this.bookChain.then(async () => {
      if (this.session !== session) throw new Error('Signed out');
      const waitMs = 1100 - (Date.now() - (this.lastBookAt.get(url) ?? 0));
      if (waitMs > 0) await wait(waitMs);
      if (this.session !== session) throw new Error('Signed out');
      this.lastBookAt.set(url, Date.now());
      try {
        return await angelFetch<T>(url, { headers: headers(session.apiKey, session.jwt) });
      } catch (error) {
        if (!(error instanceof Error) || !/\(403\)/.test(error.message)) throw error;
        await wait(1200);
        if (this.session !== session) throw new Error('Signed out');
        this.lastBookAt.set(url, Date.now());
        return angelFetch<T>(url, { headers: headers(session.apiKey, session.jwt) });
      }
    });
    this.bookChain = run.then(() => undefined, () => undefined);
    return run;
  }

  async positions(): Promise<AngelPosition[]> {
    const session = this.session;
    if (!session) throw new Error('Connect to Angel One on Market first.');
    const body = await angelFetch<PositionBody>(POSITION_URL, { headers: headers(session.apiKey, session.jwt) });
    if (!body.status && !/no position/i.test(body.message || '')) {
      throw new Error(body.message || 'Positions could not be loaded.');
    }
    return (body.data ?? []).map(mapPosition).sort((left, right) => {
      const open = Number(right.netQty !== 0) - Number(left.netQty !== 0);
      return open || left.symbol.localeCompare(right.symbol);
    });
  }

  async placeOrder(contract: GoldMiniContract, side: 'BUY' | 'SELL', lots: number): Promise<void> {
    const quantity = Math.max(1, Math.round(lots)) * Math.max(1, contract.lotSize);
    const sellPrice = side === 'SELL' ? await this.angelSellPrice(contract.token) : 0;
    const confirmed = window.confirm(side === 'SELL'
      ? `SELL ${contract.symbol} at Angel One's price ${sellPrice.toFixed(2)}, ${Math.max(1, Math.round(lots))} lot (${quantity} units)? This is sent to Angel One.`
      : `BUY ${contract.symbol} as a market order, ${Math.max(1, Math.round(lots))} lot (${quantity} units)? This is sent to Angel One.`);
    if (!confirmed) return;
    await this.sendOrder(contract, side, lots);
  }

  async sendOrder(contract: GoldMiniContract, side: 'BUY' | 'SELL', lots: number): Promise<number | null> {
    const quantity = (Math.max(1, Math.round(Number(lots))) || 1) * Math.max(1, contract.lotSize);
    const key = `${contract.token}:${side}`;
    const existing = this.resting.get(key) ?? '';
    if (side === 'SELL') {
      const filled = await this.confirmSell(contract, quantity, key, existing);
      this.appBuys.note(contract.token, contract.symbol, side, quantity);
      this.orderNote.set(`SELL filled at ${filled.price.toFixed(2)}. Order ${filled.orderId}.`);
      return filled.price;
    }
    if (existing) {
      await this.finishResting(key, existing);
      this.appBuys.note(contract.token, contract.symbol, side, quantity);
      this.orderNote.set(`${side} filled. Order ${existing}.`);
      return null;
    }
    const orderId = await this.submitOrder(contract.symbol, contract.token, side, quantity);
    if (orderId) this.resting.set(key, orderId);
    if (orderId) await this.finishResting(key, orderId);
    this.appBuys.note(contract.token, contract.symbol, side, quantity);
    this.orderNote.set(orderId ? `${side} filled. Order ${orderId}.` : `${side} filled.`);
    return null;
  }

  async sellPosition(row: AngelPosition, units: number): Promise<void> {
    const quantity = Math.max(1, Math.round(units));
    const price = await this.angelSellPrice(row.token);
    const confirmed = window.confirm(
      `SELL ${row.symbol} at Angel One's price ${price.toFixed(2)}, ${quantity} units? This is sent to Angel One.`
    );
    if (!confirmed) return;
    const filled = await this.confirmSell(
      { symbol: row.symbol, token: row.token, expiry: row.expiry, strike: row.strike ?? 0, lotSize: row.lotSize || 1, right: 'CE' },
      quantity,
      `${row.token}:SELL`
    );
    this.appBuys.note(row.token, row.symbol, 'SELL', quantity);
    this.orderNote.set(`SELL filled at ${filled.price.toFixed(2)}. Order ${filled.orderId}.`);
  }

  private async angelSellPrice(token: string): Promise<number> {
    const body = await this.postQuote<QuoteBody>({ mode: 'LTP', exchangeTokens: { MCX: [token] } });
    const row = (body.data?.fetched ?? []).find((item) => (item.symbolToken || item.symboltoken) === token);
    const price = Number(row?.ltp);
    if (!(price > 0)) throw new Error('Angel One has no live price for this sell.');
    return price;
  }

  private async confirmSell(contract: GoldMiniContract, quantity: number, key: string, existingId = ''): Promise<{ orderId: string; price: number }> {
    let orderId = existingId;
    let price = 0;
    let replacements = 0;
    if (!orderId) {
      price = await this.angelSellPrice(contract.token);
      orderId = await this.submitOrder(contract.symbol, contract.token, 'SELL', quantity, price);
      if (!orderId) throw new Error('Angel One did not accept the sell.');
      this.resting.set(key, orderId);
    }
    for (let attempt = 0; attempt < 8; attempt++) {
      await wait(500);
      const row = await this.lookupOrder(orderId);
      if (row) {
        const status = (row.orderstatus || row.status || '').toLowerCase();
        if (status === 'complete' || status === 'filled') {
          this.resting.delete(key);
          return { orderId, price: angelFill(row, price) };
        }
        if (status.includes('reject') || status === 'cancelled' || status === 'canceled') {
          this.resting.delete(key);
          if (replacements >= 3) throw new Error(row.text?.trim() || 'Angel One rejected the sell.');
          replacements++;
          price = await this.angelSellPrice(contract.token);
          orderId = await this.submitOrder(contract.symbol, contract.token, 'SELL', quantity, price);
          if (!orderId) throw new Error('Angel One did not accept the sell.');
          this.resting.set(key, orderId);
          continue;
        }
      }
      if (attempt === 3 || attempt === 6) {
        const next = await this.angelSellPrice(contract.token);
        if (next > 0 && next !== price && await this.modifySell(orderId, contract, quantity, next)) price = next;
      }
    }
    this.resting.set(key, orderId);
    throw new Error('Angel One has not filled that sell yet.');
  }

  private async modifySell(orderId: string, contract: GoldMiniContract, quantity: number, price: number): Promise<boolean> {
    const session = this.session;
    if (!session) return false;
    try {
      const body = await angelFetch<OrderBody>(MODIFY_URL, {
        method: 'POST',
        headers: headers(session.apiKey, session.jwt),
        body: JSON.stringify({
          variety: 'NORMAL',
          orderid: orderId,
          ordertype: 'LIMIT',
          producttype: 'CARRYFORWARD',
          duration: 'DAY',
          price: price.toFixed(2),
          quantity: String(quantity),
          tradingsymbol: contract.symbol,
          symboltoken: contract.token,
          exchange: 'MCX',
          triggerprice: '0'
        })
      });
      if (body.status) this.orderNote.set(`SELL moved to Angel One's price ${price.toFixed(2)}.`);
      return body.status === true;
    } catch {
      return false;
    }
  }

  private async submitOrder(symbol: string, token: string, side: 'BUY' | 'SELL', quantity: number, price = 0): Promise<string> {
    const session = this.session;
    if (!session) throw new Error('Connect to Angel One first.');
    const limit = price > 0;
    this.orderNote.set(limit ? `${side} ${price.toFixed(2)} sent to Angel One…` : `${side} sent to Angel One…`);
    const body = await angelFetch<OrderBody>(ORDER_URL, {
      method: 'POST',
      headers: headers(session.apiKey, session.jwt),
      body: JSON.stringify({
        variety: 'NORMAL',
        tradingsymbol: symbol,
        symboltoken: token,
        transactiontype: side,
        exchange: 'MCX',
        ordertype: limit ? 'LIMIT' : 'MARKET',
        producttype: 'CARRYFORWARD',
        duration: 'DAY',
        price: limit ? price.toFixed(2) : '0',
        squareoff: '0',
        stoploss: '0',
        quantity: String(quantity),
        scripconsent: 'yes'
      })
    });
    if (!body.status) throw new Error(body.message || 'The order was rejected.');
    return body.data?.orderid || body.data?.orderId || '';
  }

  private async finishResting(key: string, orderId: string): Promise<void> {
    let seen = false;
    for (let attempt = 0; attempt < 8; attempt++) {
      await wait(500);
      const row = await this.lookupOrder(orderId);
      if (!row) continue;
      seen = true;
      const status = (row.orderstatus || row.status || '').toLowerCase();
      if (status === 'complete' || status === 'filled') {
        this.resting.delete(key);
        return;
      }
      if (status.includes('reject') || status === 'cancelled' || status === 'canceled') {
        this.resting.delete(key);
        throw new Error(row.text?.trim() || 'Angel One rejected the order.');
      }
    }
    if (!seen) this.resting.delete(key);
    throw new Error(seen
      ? 'Angel One has not filled that order yet.'
      : 'Angel One did not confirm that order.');
  }

  private async lookupOrder(orderId: string): Promise<OrderRow | null> {
    const session = this.session;
    if (!session) return null;
    const body = await this.bookFetch<OrderBookBody>(ORDER_BOOK_URL);
    return (body.data ?? []).find((row) => String(row.orderid || row.orderId || '') === orderId) ?? null;
  }

  private openSocket(): void {
    const session = this.session;
    if (!session || this.paused) return;
    this.closeSocket();
    const url = `${SOCKET_URL}?clientCode=${encodeURIComponent(session.clientCode)}&feedToken=${encodeURIComponent(session.feedToken)}&apiKey=${encodeURIComponent(session.apiKey)}`;
    const socket = new WebSocket(url);
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    socket.onopen = () => {
      this.live.set(true);
      this.status.set('Live');
      this.subscribe();
      this.heartbeat = window.setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) socket.send('ping');
      }, 25000);
    };
    socket.onmessage = (event) => {
      void this.takeMessage(event.data);
    };
    socket.onerror = () => {
      this.live.set(false);
      this.status.set('Live feed interrupted');
    };
    socket.onclose = () => {
      this.live.set(false);
      if (this.socket === socket) this.socket = null;
      if (!this.paused && this.session) {
        this.refresh = window.setTimeout(() => this.openSocket(), 2000);
      }
    };
  }

  private subscribe(): void {
    this.replaceSubscription();
  }

  private replaceSubscription(): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    if (this.ltpSubscribed.length) this.sendTokens(this.ltpSubscribed, 0, 1);
    if (this.depthSubscribed.length) this.sendTokens(this.depthSubscribed, 0, 3);
    const known = new Set(this.tokens);
    const depth = this.depthTokens.filter((token) => known.has(token));
    this.depthTokens = depth;
    const depthSet = new Set(depth);
    const ltp = this.tokens.filter((token) => !depthSet.has(token));
    this.ltpSubscribed = ltp;
    this.depthSubscribed = depth.slice();
    if (ltp.length) this.sendTokens(ltp, 1, 1);
    if (depth.length) this.sendTokens(depth, 1, 3);
  }

  private sendTokens(tokens: string[], action: 0 | 1, mode: 1 | 3): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    for (let index = 0; index < tokens.length; index += 100) {
      socket.send(JSON.stringify({
        correlationID: `g${mode}${action}${index}`.slice(0, 10),
        action,
        params: { mode, tokenList: [{ exchangeType: 5, tokens: tokens.slice(index, index + 100) }] }
      }));
    }
  }

  private async takeMessage(data: unknown): Promise<void> {
    if (typeof data === 'string') return;
    const buffer = data instanceof ArrayBuffer ? data : data instanceof Blob ? await data.arrayBuffer() : null;
    if (!buffer) return;
    this.applyTicks(readTicks(buffer));
  }

  private applyTicks(ticks: FeedTick[]): void {
    if (ticks.length === 0) return;
    const now = Date.now();
    let priceChanged = false;
    let bookChanged = false;
    const prices = { ...this.prices() };
    const books = { ...this.books() };
    for (const tick of ticks) {
      this.tickAt.set(tick.token, now);
      if (prices[tick.token] !== tick.ltp) {
        prices[tick.token] = tick.ltp;
        priceChanged = true;
      }
      if (tick.buy == null && tick.sell == null) continue;
      const current = books[tick.token];
      if (!current || current.buy !== tick.buy || current.sell !== tick.sell) {
        books[tick.token] = { buy: tick.buy, sell: tick.sell };
        bookChanged = true;
      }
    }
    if (priceChanged) this.prices.set(prices);
    if (bookChanged) this.books.set(books);
  }

  private enqueueQuote(task: () => Promise<void>): void {
    this.quoteChain = this.quoteChain.then(task).catch(() => undefined);
  }

  private async postQuote<T>(body: unknown): Promise<T> {
    const session = this.session;
    if (!session) throw new Error('Signed out');
    const waitMs = 1100 - (Date.now() - this.lastQuoteAt);
    if (waitMs > 0) await wait(waitMs);
    if (this.session !== session) throw new Error('Signed out');
    this.lastQuoteAt = Date.now();
    return angelFetch<T>(QUOTE_URL, {
      method: 'POST',
      headers: headers(session.apiKey, session.jwt),
      body: JSON.stringify(body)
    });
  }

  private async seedQuotes(): Promise<void> {
    const session = this.session;
    const tokens = this.tokens.slice();
    if (!session || tokens.length === 0) return;
    for (let index = 0; index < tokens.length; index += 50) {
      if (this.session !== session) return;
      const started = Date.now();
      try {
        const body = await this.postQuote<QuoteBody>({ mode: 'LTP', exchangeTokens: { MCX: tokens.slice(index, index + 50) } });
        const next: Record<string, number> = {};
        for (const row of body.data?.fetched ?? []) {
          const token = row.symbolToken || row.symboltoken;
          const price = Number(row.ltp);
          if (!token || !Number.isFinite(price) || price <= 0 || newerThan(this.tickAt, token, started)) continue;
          next[token] = price;
        }
        if (Object.keys(next).length) this.prices.update((current) => ({ ...current, ...next }));
      } catch {
        this.status.set(this.live() ? 'Live' : 'Quote refresh failed');
      }
    }
  }

  private async seedDepth(): Promise<void> {
    const session = this.session;
    const tokens = this.depthTokens.slice();
    if (!session || tokens.length === 0) return;
    if (this.session !== session) return;
    const started = Date.now();
    try {
      const body = await this.postQuote<FullQuoteBody>({ mode: 'FULL', exchangeTokens: { MCX: tokens } });
      const prices: Record<string, number> = {};
      const books: Record<string, DepthQuote> = {};
      for (const row of body.data?.fetched ?? []) {
        const token = row.symbolToken || row.symboltoken;
        if (!token || newerThan(this.tickAt, token, started)) continue;
        const ltp = Number(row.ltp);
        if (Number.isFinite(ltp) && ltp > 0) prices[token] = ltp;
        const buy = bestAsk(row.depth?.sell);
        const sell = bestBid(row.depth?.buy);
        if (buy != null || sell != null) books[token] = { buy, sell };
      }
      if (Object.keys(prices).length) this.prices.update((current) => ({ ...current, ...prices }));
      if (Object.keys(books).length) this.books.update((current) => ({ ...current, ...books }));
    } catch {
      this.status.set(this.live() ? 'Live' : 'Quote refresh failed');
    }
  }

  private closeSocket(): void {
    if (this.heartbeat != null) {
      window.clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
    if (this.refresh != null) {
      window.clearTimeout(this.refresh);
      this.refresh = null;
    }
    const socket = this.socket;
    this.socket = null;
    this.ltpSubscribed = [];
    this.depthSubscribed = [];
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
    this.live.set(false);
  }
}

function angelKey(userId: number): string {
  return `goldm_angel_user_${userId}`;
}

function readAngel(raw: string | null): { clientCode: string; apiKey: string; pin: string } {
  if (!raw) return { clientCode: '', apiKey: '', pin: '' };
  try {
    const parsed = JSON.parse(raw) as { clientCode?: string; apiKey?: string; pin?: string };
    return {
      clientCode: parsed.clientCode ?? '',
      apiKey: parsed.apiKey ?? '',
      pin: parsed.pin ?? ''
    };
  } catch {
    return { clientCode: '', apiKey: '', pin: '' };
  }
}

function headers(apiKey: string, jwt?: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-UserType': 'USER',
    'X-SourceID': 'WEB',
    'X-ClientLocalIP': '127.0.0.1',
    'X-ClientPublicIP': '127.0.0.1',
    'X-MACAddress': '00:00:00:00:00:00',
    'X-PrivateKey': apiKey,
    ...(jwt ? { Authorization: `Bearer ${jwt}` } : {})
  };
}

async function angelFetch<T>(url: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new Error('Angel One could not be reached.');
  }
  const body = await response.json().catch(() => null) as (T & { message?: string; status?: boolean }) | null;
  if (!response.ok) throw new Error(body?.message || `Angel One rejected the request (${response.status}).`);
  if (!body) throw new Error('Angel One returned an empty response.');
  return body;
}

function readTicks(buffer: ArrayBuffer): FeedTick[] {
  const view = new DataView(buffer);
  const ticks: FeedTick[] = [];
  let offset = 0;
  while (offset + 51 <= buffer.byteLength) {
    const mode = view.getUint8(offset);
    const size = mode === 1 ? 51 : mode === 2 ? 123 : mode === 3 ? 379 : 0;
    if (!size || offset + size > buffer.byteLength) break;
    const tick = readTick(view, offset, mode);
    if (tick) ticks.push(tick);
    offset += size;
  }
  return ticks;
}

function readTick(view: DataView, offset: number, mode: number): FeedTick | null {
  const bytes = new Uint8Array(view.buffer, view.byteOffset + offset + 2, 25);
  const end = bytes.indexOf(0);
  const token = new TextDecoder().decode(end < 0 ? bytes : bytes.subarray(0, end)).trim();
  const scale = view.getUint8(offset + 1) === 13 ? 10000000 : 100;
  const ltp = Number(view.getBigInt64(offset + 43, true)) / scale;
  if (!token || !Number.isFinite(ltp) || ltp <= 0) return null;
  if (mode !== 3) return { token, ltp, buy: null, sell: null };
  return { token, ltp, ...readBook(view, offset, scale) };
}

function readBook(view: DataView, offset: number, scale: number): DepthQuote {
  let bid = 0;
  let ask = 0;
  for (let level = 0; level < 10; level++) {
    const start = offset + 147 + level * 20;
    const flag = view.getInt16(start, true);
    const price = Number(view.getBigInt64(start + 10, true)) / scale;
    if (!Number.isFinite(price) || price <= 0) continue;
    if (flag === 1 && price > bid) bid = price;
    if (flag === 0 && (ask === 0 || price < ask)) ask = price;
  }
  return { buy: ask > 0 ? ask : null, sell: bid > 0 ? bid : null };
}

function bestBid(levels?: { price?: number | string }[]): number | null {
  let best = 0;
  for (const level of levels ?? []) {
    const price = Number(level?.price);
    if (Number.isFinite(price) && price > best) best = price;
  }
  return best > 0 ? best : null;
}

function bestAsk(levels?: { price?: number | string }[]): number | null {
  let best = 0;
  for (const level of levels ?? []) {
    const price = Number(level?.price);
    if (Number.isFinite(price) && price > 0 && (best === 0 || price < best)) best = price;
  }
  return best > 0 ? best : null;
}

function newerThan(at: Map<string, number>, token: string, started: number): boolean {
  return (at.get(token) ?? 0) > started;
}

function sameTokens(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((token, index) => token === right[index]);
}

function clock(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toBar(row: unknown): PriceBar | null {
  if (!Array.isArray(row) || row.length < 5) return null;
  const time = Math.floor(new Date(String(row[0])).getTime() / 1000);
  const open = Number(row[1]);
  const high = Number(row[2]);
  const low = Number(row[3]);
  const close = Number(row[4]);
  if (!Number.isFinite(time) || ![open, high, low, close].every(Number.isFinite)) return null;
  return { time, open, high, low, close };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

interface LoginBody {
  status?: boolean;
  message?: string;
  data?: { jwtToken?: string; feedToken?: string };
}

interface PositionBody {
  status?: boolean;
  message?: string;
  data?: PositionRow[] | null;
}

interface PositionRow {
  exchange?: string;
  symboltoken?: string;
  producttype?: string;
  tradingsymbol?: string;
  instrumenttype?: string;
  buyqty?: string;
  sellqty?: string;
  buyamount?: string;
  sellamount?: string;
  strikeprice?: string;
  optiontype?: string;
  expirydate?: string;
  lotsize?: string;
  cfbuyqty?: string;
  cfsellqty?: string;
  buyavgprice?: string;
  sellavgprice?: string;
  avgnetprice?: string;
  netvalue?: string;
  netqty?: string;
  netprice?: string;
  ltp?: string;
  pnl?: string;
  unrealised?: string;
  realised?: string;
}

function mapPosition(row: PositionRow): AngelPosition {
  const realised = money(row.realised);
  const unrealised = money(row.unrealised);
  const pnl = row.pnl == null || row.pnl === '' ? realised + unrealised : money(row.pnl);
  return {
    symbol: row.tradingsymbol || '—',
    exchange: row.exchange || '—',
    product: row.producttype || '—',
    instrument: row.instrumenttype || '—',
    expiry: row.expirydate || '—',
    strike: row.strikeprice == null || row.strikeprice === '' ? null : money(row.strikeprice),
    optionType: row.optiontype || '—',
    token: row.symboltoken || '',
    lotSize: money(row.lotsize),
    netQty: money(row.netqty),
    buyQty: money(row.buyqty),
    sellQty: money(row.sellqty),
    cfBuyQty: money(row.cfbuyqty),
    cfSellQty: money(row.cfsellqty),
    buyAvg: money(row.buyavgprice),
    sellAvg: money(row.sellavgprice),
    netAvg: money(row.avgnetprice || row.netprice),
    ltp: money(row.ltp),
    buyAmount: money(row.buyamount),
    sellAmount: money(row.sellamount),
    netValue: money(row.netvalue),
    realised,
    unrealised,
    pnl
  };
}

function money(value: string | undefined): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

interface OrderBody {
  status?: boolean;
  message?: string;
  data?: { orderid?: string; orderId?: string };
}

interface OrderRow {
  orderid?: string;
  orderId?: string;
  orderstatus?: string;
  status?: string;
  text?: string;
  averageprice?: string | number;
  price?: string | number;
}

function angelFill(row: OrderRow, fallback: number): number {
  const average = Number(row.averageprice);
  if (average > 0) return average;
  const price = Number(row.price);
  return price > 0 ? price : fallback;
}

interface OrderBookBody {
  status?: boolean;
  message?: string;
  data?: OrderRow[];
}

export interface AngelOrderSave {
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

export interface AngelFillSave {
  orderId: string;
  fillId: string;
  symbol: string;
  side: string;
  fillPrice: number;
  fillSize: number;
  filledAt: string;
}

interface AngelOrderBookBody {
  status?: boolean;
  message?: string;
  data?: AngelOrderBookRow[] | null;
}

interface AngelOrderBookRow {
  orderid?: string | number;
  orderId?: string | number;
  uniqueorderid?: string;
  tradingsymbol?: string;
  symboltoken?: string;
  exchange?: string;
  transactiontype?: string;
  ordertype?: string;
  producttype?: string;
  quantity?: string | number;
  filledshares?: string | number;
  price?: string | number;
  averageprice?: string | number;
  status?: string;
  orderstatus?: string;
  updatetime?: string;
  exchtime?: string;
  strikeprice?: string | number;
  optiontype?: string;
  expirydate?: string;
  lotsize?: string | number;
  text?: string;
}

interface TradeBookBody {
  status?: boolean;
  message?: string;
  data?: TradeBookRow[] | null;
}

interface TradeBookRow {
  orderid?: string | number;
  fillid?: string | number;
  tradingsymbol?: string;
  transactiontype?: string;
  fillprice?: string | number;
  fillsize?: string | number;
  filltime?: string;
}

function mapOrder(row: AngelOrderBookRow): AngelOrderSave | null {
  const orderId = String(row.orderid || row.orderId || '').trim();
  const symbol = (row.tradingsymbol || '').trim();
  const side = (row.transactiontype || '').trim().toUpperCase();
  if (!orderId || !symbol || (side !== 'BUY' && side !== 'SELL')) return null;
  const strike = Number(row.strikeprice);
  const lotSize = Number(row.lotsize);
  return {
    orderId,
    uniqueOrderId: (row.uniqueorderid || '').trim(),
    symbol,
    token: (row.symboltoken || '').trim(),
    exchange: (row.exchange || '').trim(),
    side,
    orderType: (row.ordertype || '').trim(),
    product: (row.producttype || '').trim(),
    quantity: money(String(row.quantity ?? '')),
    filledQty: money(String(row.filledshares ?? '')),
    price: money(String(row.price ?? '')),
    averagePrice: money(String(row.averageprice ?? '')),
    status: (row.orderstatus || row.status || '').trim(),
    orderedAt: angelStamp(row.updatetime || row.exchtime || ''),
    strike: Number.isFinite(strike) && strike > 0 ? strike : null,
    optionType: (row.optiontype || '').trim(),
    expiry: (row.expirydate || '').trim(),
    lotSize: Number.isFinite(lotSize) && lotSize > 0 ? lotSize : null,
    note: (row.text || '').trim()
  };
}

function mapFill(row: TradeBookRow, day: string): AngelFillSave | null {
  const orderId = String(row.orderid || '').trim();
  const fillId = String(row.fillid || '').trim();
  const symbol = (row.tradingsymbol || '').trim();
  const side = (row.transactiontype || '').trim().toUpperCase();
  const fillPrice = money(String(row.fillprice ?? ''));
  const fillSize = money(String(row.fillsize ?? ''));
  if (!orderId || !fillId || !symbol || (side !== 'BUY' && side !== 'SELL') || !(fillPrice > 0) || !(fillSize > 0)) return null;
  return {
    orderId,
    fillId,
    symbol,
    side,
    fillPrice,
    fillSize,
    filledAt: fillStamp(day, row.filltime || '')
  };
}

function angelStamp(value: string): string {
  const match = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(value.trim());
  if (!match) return new Date().toISOString();
  const month = monthIndex(match[2]);
  if (month < 0) return new Date().toISOString();
  const date = new Date(Number(match[3]), month, Number(match[1]), Number(match[4] || 0), Number(match[5] || 0), Number(match[6] || 0));
  return date.toISOString();
}

function fillStamp(day: string, time: string): string {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?/.exec(time.trim());
  const date = new Date(`${day}T00:00:00`);
  if (match) date.setHours(Number(match[1]), Number(match[2]), Number(match[3] || 0), 0);
  return date.toISOString();
}

function localDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function monthIndex(value: string): number {
  return ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(value.slice(0, 3).toLowerCase());
}

interface QuoteBody {
  data?: { fetched?: { symbolToken?: string; symboltoken?: string; ltp?: number | string }[] };
}

interface FullQuoteBody {
  data?: {
    fetched?: {
      symbolToken?: string;
      symboltoken?: string;
      ltp?: number | string;
      depth?: { buy?: { price?: number | string }[]; sell?: { price?: number | string }[] };
    }[];
  };
}

interface FeedTick {
  token: string;
  ltp: number;
  buy: number | null;
  sell: number | null;
}

interface RmsBody {
  data?: { availablecash?: string | number };
}

interface CandleBody {
  status?: boolean;
  message?: string;
  data?: unknown[];
}
