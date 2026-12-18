import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, effect, ElementRef, inject, OnDestroy, OnInit, signal, ViewChild } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AngelPosition, AngelService, PriceBar } from '../../core/angel.service';
import { errorMessage } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { DeskLock } from '../../core/desk-lock';
import { RunningStrikes } from '../../core/running-strikes';
import { currentUserId, readUserItem, writeUserItem } from '../../core/user-store';
import { decideLot, emptyPlan, LotPlan } from '../../core/lot-plan';
import { MarketService } from '../../core/market.service';
import { Commodity, GoldMiniContract } from '../../core/models';
import { AlgoRound, AlgoView } from '../../core/strike-plan';
import { TradeSettings } from '../../core/trade-settings';
import { PriceChart } from '../../shared/price-chart';

interface ChainRow {
  strike: number;
  call: GoldMiniContract | null;
  put: GoldMiniContract | null;
}

interface StrikeBoard {
  key: string;
  strike: number;
  side: 'CE' | 'PE';
  chart: 'candle' | 'line';
  trading: boolean;
  bars: PriceBar[];
  chartLoading: boolean;
  chartError: string | null;
  plan: LotPlan;
  rounds: AlgoRound[];
  view: AlgoView;
  seenBuy: number | null;
  seenSell: number | null;
  seenProfit: number;
  seenLoss: number;
}

@Component({
  selector: 'app-angel',
  imports: [DatePipe, DecimalPipe, PriceChart],
  templateUrl: './angel.html',
  host: { '[class.is-popup]': 'popup()' }
})
export class AngelPage implements OnInit, OnDestroy {
  private readonly market = inject(MarketService);
  private readonly auth = inject(AuthService);
  private readonly desk = inject(DeskLock);
  private readonly running = inject(RunningStrikes);
  private readonly route = inject(ActivatedRoute);
  readonly angel = inject(AngelService);
  readonly trade = inject(TradeSettings);
  readonly popup = signal(this.route.snapshot.queryParamMap.has('strike'));
  @ViewChild('commodityPick') private commodityPick?: ElementRef<HTMLSelectElement>;
  private feedStop: (() => void) | undefined;
  private chainTicket = 0;

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly expiries = signal<string[]>([]);
  readonly expiry = signal('');
  readonly future = signal<GoldMiniContract | null>(null);
  readonly rows = signal<ChainRow[]>([]);
  readonly lots = signal(1);
  readonly ordering = signal<string | null>(null);
  readonly pin = signal('');
  readonly totp = signal('');
  readonly strikeFilter = signal('');
  readonly brokerLot = signal<AngelPosition | null>(null);
  private rememberReady = false;
  readonly commodities = signal<Commodity[]>([]);
  readonly commodity = signal(readUserItem(currentUserId(), 'commodity') || 'GOLDM');
  readonly boards = signal<StrikeBoard[]>([]);
  readonly visibleRows = computed(() => filterStrikes(this.rows(), this.strikeFilter()));
  readonly atm = computed(() => nearestStrike(this.rows(), this.angel.prices()[this.future()?.token ?? '']));

  private options: GoldMiniContract[] = [];
  private readonly sending = new Set<string>();

  constructor() {
    effect(() => this.followBoards());
    effect(() => {
      if (!this.popup() || !this.rememberReady) return;
      const board = this.boards()[0];
      const expiry = this.expiry();
      if (!board || !expiry) return;
      saveBoardState(expiry, board);
    });
  }

  async ngOnInit(): Promise<void> {
    if (this.popup()) {
      const session = await window.goldm?.strikeSession();
      if (session) {
        this.angel.adopt(session);
        this.angel.resume();
      }
      this.feedStop = window.goldm?.onStrikeFeed((feed) => this.angel.ingest(feed.prices ?? {}, feed.books ?? {}));
      const expiry = this.route.snapshot.queryParamMap.get('expiry') ?? '';
      if (expiry) this.expiry.set(expiry);
      void this.auth.refresh();
      await this.loadChain();
      const strike = Number(this.route.snapshot.queryParamMap.get('strike'));
      const side = this.route.snapshot.queryParamMap.get('side') === 'PE' ? 'PE' : 'CE';
      const chart = this.route.snapshot.queryParamMap.get('chart') === 'line' ? 'line' : 'candle';
      this.openFocused(strike, side, chart);
      if (this.route.snapshot.queryParamMap.get('run') === '1') {
        const board = this.boards()[0];
        if (board && !board.trading) this.startTrading(board, true);
      }
      this.rememberReady = true;
      return;
    }
    this.feedStop = window.goldm?.onStrikeRefresh(() => {
      window.goldm?.publishStrike({ prices: this.angel.prices(), books: this.angel.books() });
    });
    this.running.bind(() => this.detachRunning());
    this.pin.set(this.angel.brokerPin());
    void this.auth.refresh();
    void this.loadChain();
    if (this.angel.connected()) this.angel.resume();
  }

  ngOnDestroy(): void {
    if (!this.popup()) {
      this.detachRunning();
      this.running.unbind();
    }
    this.desk.trading.set(false);
    window.goldm?.setStrikeBusy(this.popup() ? false : this.desk.live());
    this.feedStop?.();
    this.angel.pause();
  }

  async loadChain(): Promise<void> {
    const ticket = ++this.chainTicket;
    this.loading.set(true);
    this.error.set(null);
    try {
      const list = await this.market.commodities();
      if (ticket !== this.chainTicket) return;
      this.commodities.set(list);
      const selected = list.some((item) => item.code === this.commodity())
        ? this.commodity()
        : list.find((item) => item.code === 'GOLDM')?.code ?? list[0]?.code ?? 'GOLDM';
      this.commodity.set(selected);
      writeUserItem(currentUserId(), 'commodity', selected);
      const chain = await this.market.chain(selected);
      if (ticket !== this.chainTicket) return;
      this.future.set(chain.future);
      this.options = chain.options;
      const expiries = [...new Set(chain.options.map((option) => option.expiry))].sort((left, right) => expiryTime(left) - expiryTime(right));
      this.expiries.set(expiries);
      this.expiry.set(this.expiry() && expiries.includes(this.expiry()) ? this.expiry() : expiries[0] ?? '');
      this.applyExpiry();
    } catch (error) {
      if (ticket !== this.chainTicket) return;
      this.error.set(errorMessage(error, 'The option chain could not be loaded.'));
    } finally {
      if (ticket === this.chainTicket) this.loading.set(false);
      this.alignCommoditySelect();
    }
  }

  private alignCommoditySelect(): void {
    const selected = this.commodity();
    queueMicrotask(() => {
      const element = this.commodityPick?.nativeElement;
      if (element && element.value !== selected) element.value = selected;
    });
  }

  chooseCommodity(event: Event): void {
    this.detachRunning();
    const code = (event.target as HTMLSelectElement).value;
    if (!code || code === this.commodity()) return;
    this.commodity.set(code);
    writeUserItem(currentUserId(), 'commodity', code);
    this.expiry.set('');
    this.strikeFilter.set('');
    this.boards.set([]);
    this.syncDepth();
    void this.loadChain();
  }

  commodityName(): string {
    return this.commodities().find((item) => item.code === this.commodity())?.name ?? this.commodity();
  }

  chooseExpiry(event: Event): void {
    this.detachRunning();
    this.expiry.set((event.target as HTMLSelectElement).value);
    this.applyExpiry();
  }

  setStrikeFilter(event: Event): void {
    this.strikeFilter.set((event.target as HTMLInputElement).value);
  }

  setLots(event: Event): void {
    const value = Math.round(Number((event.target as HTMLInputElement).value));
    this.lots.set(Number.isFinite(value) && value > 0 ? value : 1);
  }

  setLot(event: Event): void {
    this.trade.setLotSize(numberFrom(event));
  }

  setProfit(event: Event): void {
    this.trade.setProfitPercent(numberFrom(event));
  }

  setLoss(event: Event): void {
    this.trade.setLossPercent(numberFrom(event));
  }

  setPin(event: Event): void {
    this.pin.set((event.target as HTMLInputElement).value);
  }

  setTotp(event: Event): void {
    this.totp.set((event.target as HTMLInputElement).value);
  }

  setClient(event: Event): void {
    this.angel.clientCode.set((event.target as HTMLInputElement).value);
  }

  setKey(event: Event): void {
    this.angel.apiKey.set((event.target as HTMLInputElement).value);
  }

  async connect(): Promise<void> {
    this.error.set(null);
    this.angel.orderNote.set(null);
    try {
      await this.angel.connect(this.angel.clientCode(), this.angel.apiKey(), this.pin(), this.totp());
      this.pin.set('');
      this.totp.set('');
      this.applyExpiry();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Angel One login failed.');
    }
  }

  openStrike(row: ChainRow): void {
    const side: 'CE' | 'PE' = row.call ? 'CE' : 'PE';
    const key = `${row.strike}-${side}`;
    if (this.boards().some((board) => board.key === key)) return;
    const board = emptyBoard(key, row.strike, side);
    this.boards.update((list) => [...list, board]);
    this.syncDepth();
    void this.loadBoardChart(board);
  }

  isOpen(strike: number): boolean {
    return this.boards().some((board) => board.strike === strike);
  }

  setChart(board: StrikeBoard, chart: 'candle' | 'line'): void {
    this.patch(board.key, { chart });
  }

  liveTrading(): boolean {
    return this.auth.user()?.liveTrading === true;
  }

  liveLocked(): boolean {
    return this.liveTrading() && this.boards().some((board) => board.trading);
  }

  startTrading(board: StrikeBoard, resume = false): void {
    if (this.liveTrading() && !resume) {
      if (!this.angel.connected()) {
        this.error.set('Connect to Angel One before starting an actual trade.');
        return;
      }
      const lots = Math.max(0, Math.round(this.trade.lotSize()));
      if (!(lots > 0)) {
        this.error.set('Set a lot size before starting an actual trade.');
        return;
      }
      const contract = this.contractOf(board);
      const name = contract?.symbol ?? `${board.side} ${board.strike}`;
      const confirmed = window.confirm(`Start actual trades on ${name}? Each buy and sell is a market order sent to Angel One, ${lots} lot.`);
      if (!confirmed) return;
    }
    if (resume) {
      this.patch(board.key, { trading: true });
      this.holdWindow();
      return;
    }
    this.patch(board.key, {
      trading: true,
      plan: emptyPlan(),
      rounds: [],
      seenBuy: null,
      seenSell: null,
      seenProfit: this.trade.profitPercent(),
      seenLoss: this.trade.lossPercent(),
      view: { scenario: 'S1', note: 'S1. Waiting for the first Sell price.', realized: 0 }
    });
    this.holdWindow();
  }

  stopTrading(board: StrikeBoard): void {
    this.patch(board.key, { trading: false });
    this.holdWindow();
  }

  closeBoard(board: StrikeBoard): void {
    if (board.trading) return;
    if (this.popup()) {
      window.goldm?.closeWindow();
      return;
    }
    this.boards.update((list) => list.filter((item) => item.key !== board.key));
    this.syncDepth();
  }

  detachRunning(): void {
    if (this.popup()) return;
    const running = this.boards().filter((board) => board.trading);
    if (!running.length) return;
    for (const board of running) this.openStrikeWindow(board, true);
    this.boards.update((list) => list.filter((board) => !board.trading));
    this.holdWindow();
    this.syncDepth();
  }

  popBoard(board: StrikeBoard): void {
    const running = board.trading;
    this.openStrikeWindow(board, running);
    if (!running) return;
    this.boards.update((list) => list.filter((item) => item.key !== board.key));
    this.holdWindow();
    this.syncDepth();
  }

  private openStrikeWindow(board: StrikeBoard, trading: boolean): void {
    const contract = this.contractOf(board);
    saveBoardState(this.expiry(), { ...board, trading }, {
      token: contract?.token ?? '',
      price: contract ? this.angel.prices()[contract.token] ?? null : null,
      buy: contract ? this.angel.books()[contract.token]?.buy ?? null : null,
      sell: contract ? this.angel.books()[contract.token]?.sell ?? null : null
    });
    const request = {
      strike: board.strike,
      side: board.side,
      expiry: this.expiry(),
      chart: board.chart,
      trading,
      session: this.angel.snapshot()
    };
    if (window.goldm?.openStrike) {
      void window.goldm.openStrike(request);
      return;
    }
    const params = new URLSearchParams({
      strike: String(board.strike),
      side: board.side,
      expiry: this.expiry(),
      chart: board.chart
    });
    if (trading) params.set('run', '1');
    window.open(`/strike?${params.toString()}`, `goldm-${board.key}`, 'noopener,width=1180,height=820');
  }

  contractOf(board: StrikeBoard): GoldMiniContract | null {
    const row = this.rows().find((item) => item.strike === board.strike);
    if (!row) return null;
    return board.side === 'CE' ? row.call : row.put;
  }

  boardPrice(board: StrikeBoard): number | null {
    const contract = this.contractOf(board);
    if (!contract) return null;
    const latest = this.angel.prices()[contract.token];
    if (latest != null && latest > 0) return latest;
    const buy = this.angel.books()[contract.token]?.buy;
    return buy != null && buy > 0 ? buy : null;
  }

  boardRounds(board: StrikeBoard): AlgoRound[] {
    return [...board.rounds].sort((left, right) => {
      if ((left.status === 'Hold') !== (right.status === 'Hold')) return left.status === 'Hold' ? -1 : 1;
      return right.at.localeCompare(left.at);
    });
  }

  async order(contract: GoldMiniContract | null, side: 'BUY' | 'SELL', event: Event): Promise<void> {
    event.stopPropagation();
    if (this.liveLocked() || !contract || this.ordering()) return;
    this.ordering.set(`${contract.token}-${side}`);
    this.error.set(null);
    try {
      await this.angel.placeOrder(contract, side, this.lots());
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'The order could not be sent.');
    } finally {
      this.ordering.set(null);
    }
  }

  price(contract: GoldMiniContract | null): number | null {
    if (!contract) return null;
    const value = this.angel.prices()[contract.token];
    return value == null ? null : value;
  }

  quote(contract: GoldMiniContract | null, side: 'buy' | 'sell'): number | null {
    if (!contract) return null;
    const value = this.angel.books()[contract.token]?.[side];
    return value == null ? null : value;
  }

  expiryLabel(value: string): string {
    const match = /^(\d{2})([A-Z]{3})(\d{4})$/.exec(value);
    if (!match) return value;
    const month = ({ JAN: 'Jan', FEB: 'Feb', MAR: 'Mar', APR: 'Apr', MAY: 'May', JUN: 'Jun', JUL: 'Jul', AUG: 'Aug', SEP: 'Sep', OCT: 'Oct', NOV: 'Nov', DEC: 'Dec' } as Record<string, string>)[match[2]] ?? match[2];
    return `${Number(match[1])} ${month} ${match[3]}`;
  }

  private applyExpiry(): void {
    const expiry = this.expiry();
    const selected = this.options.filter((option) => option.expiry === expiry);
    const byStrike = new Map<number, ChainRow>();
    for (const option of selected) {
      const row = byStrike.get(option.strike) ?? { strike: option.strike, call: null, put: null };
      if (option.right === 'CE') row.call = option;
      if (option.right === 'PE') row.put = option;
      byStrike.set(option.strike, row);
    }
    const rows = [...byStrike.values()].sort((left, right) => left.strike - right.strike);
    this.rows.set(rows);
    const openStrikes = new Set(rows.map((row) => row.strike));
    if (this.boards().some((board) => !openStrikes.has(board.strike))) {
      this.boards.update((list) => list.filter((board) => openStrikes.has(board.strike)));
    }
    const watched = rows.flatMap((row) => [row.call, row.put]).filter((contract): contract is GoldMiniContract => !!contract);
    const future = this.future();
    const depth = this.depthTokens();
    this.angel.watch(future ? [future, ...watched] : watched, depth);
  }

  private async loadBoardChart(board: StrikeBoard): Promise<void> {
    const contract = this.contractOf(board);
    this.patch(board.key, { chartError: null, bars: [], chartLoading: false });
    if (!contract) {
      this.patch(board.key, { chartError: board.side === 'CE' ? 'This strike has no call.' : 'This strike has no put.' });
      return;
    }
    if (!this.angel.connected()) {
      this.patch(board.key, { chartError: 'Connect to Angel One to load the chart.' });
      return;
    }
    this.patch(board.key, { chartLoading: true });
    try {
      const bars = await this.angel.candles(contract.token);
      this.patch(board.key, {
        bars,
        chartLoading: false,
        chartError: bars.length === 0 ? 'No candles for this strike in the last 5 days.' : null
      });
    } catch (error) {
      this.patch(board.key, {
        chartLoading: false,
        chartError: error instanceof Error ? error.message : 'The chart could not be loaded.'
      });
    }
  }

  private holdWindow(): void {
    const trading = this.boards().some((board) => board.trading);
    const live = trading && this.liveTrading();
    this.desk.trading.set(live);
    window.goldm?.setStrikeBusy(this.popup() ? trading : this.desk.live());
  }

  private openFocused(strike: number, side: 'CE' | 'PE', chart: 'candle' | 'line'): void {
    const row = this.rows().find((item) => item.strike === strike);
    const contract = side === 'CE' ? row?.call : row?.put;
    if (!row || !contract) {
      this.error.set('That strike is not on this expiry.');
      return;
    }
    const saved = readBoardState(this.expiry(), strike, side);
    const board = {
      ...emptyBoard(`${strike}-${side}`, strike, side),
      chart,
      ...(saved ? {
        trading: saved.trading,
        plan: saved.plan,
        rounds: saved.rounds,
        view: saved.view,
        seenBuy: saved.seenBuy,
        seenSell: saved.seenSell,
        seenProfit: saved.seenProfit,
        seenLoss: saved.seenLoss
      } : {})
    };
    this.boards.set([board]);
    if (saved?.token) this.angel.prime(saved.token, saved.price, saved.buy, saved.sell);
    this.syncDepth();
    void this.loadBoardChart(board);
    void this.loadBrokerLot(contract.token, contract.symbol);
    document.title = `GoldM ${this.commodityName()} ${this.expiryLabel(this.expiry())} ${side} ${strike.toLocaleString('en-IN')}`;
  }

  private async loadBrokerLot(token: string, symbol: string): Promise<void> {
    try {
      const rows = await this.angel.positions();
      this.brokerLot.set(rows.find((row) => row.netQty !== 0 && (row.token === token || row.symbol === symbol)) ?? null);
    } catch {
      this.brokerLot.set(null);
    }
  }

  private followBoards(): void {
    const books = this.angel.books();
    const prices = this.angel.prices();
    if (!this.popup()) window.goldm?.publishStrike({ prices, books });
    const profitPercent = this.trade.profitPercent();
    const lossPercent = this.trade.lossPercent();
    const live = this.liveTrading();
    let changed = false;
    const next = this.boards().map((board) => {
      if (!board.trading || this.sending.has(board.key)) return board;
      const contract = this.contractOf(board);
      const buy = contract ? books[contract.token]?.buy ?? null : null;
      const sell = contract ? books[contract.token]?.sell ?? null : null;
      if (buy == null || sell == null) {
        if (board.view.scenario === 'S0') return board;
        changed = true;
        return { ...board, view: { scenario: 'S0', note: 'S0. Waiting for a normal Buy and Sell quote.', realized: board.plan.realized } };
      }
      if (buy === board.seenBuy && sell === board.seenSell && profitPercent === board.seenProfit && lossPercent === board.seenLoss) return board;
      const lots = live ? Math.max(0, Math.round(this.trade.lotSize())) : 1;
      const decision = decideLot(board.plan, buy, sell, lots, profitPercent, lossPercent);
      if (live && (decision.action === 'buy' || decision.action === 'sell')) {
        if (!contract) {
          changed = true;
          return { ...board, view: { scenario: 'S0', note: 'S0. This strike has no contract to trade.', realized: board.plan.realized } };
        }
        this.sending.add(board.key);
        void this.angel.sendOrder(contract, decision.action === 'buy' ? 'BUY' : 'SELL', decision.lots)
          .then((filled) => {
            this.boards.update((list) => list.map((item) =>
              item.key === board.key ? stepBoard(item, buy, sell, profitPercent, lossPercent, lots, filled) : item
            ));
          })
          .catch((error) => {
            const message = error instanceof Error ? error.message : 'The Angel One order could not be sent.';
            this.error.set(message);
            this.angel.orderNote.set(message);
            this.boards.update((list) => list.map((item) => item.key === board.key && item.trading
              ? { ...item, seenBuy: buy, seenSell: sell, view: { ...item.view, note: message } }
              : item));
          })
          .finally(() => this.sending.delete(board.key));
        return board;
      }
      changed = true;
      return stepBoard(board, buy, sell, profitPercent, lossPercent, lots);
    });
    if (changed) this.boards.set(next);
  }

  private patch(key: string, change: Partial<StrikeBoard>): void {
    this.boards.update((list) => list.map((board) => board.key === key ? { ...board, ...change } : board));
  }

  private syncDepth(): void {
    this.angel.focus(this.depthTokens());
  }

  private depthTokens(): string[] {
    return this.boards()
      .map((board) => this.contractOf(board)?.token)
      .filter((token): token is string => !!token);
  }
}

function boardStateKey(expiry: string, strike: number, side: string): string {
  return `strike_${expiry}_${strike}_${side}`;
}

function saveBoardState(expiry: string, board: StrikeBoard, quote?: { token: string; price: number | null; buy: number | null; sell: number | null }): void {
  if (!expiry) return;
  const previous = readBoardState(expiry, board.strike, board.side);
  writeUserItem(currentUserId(), boardStateKey(expiry, board.strike, board.side), JSON.stringify({
    trading: board.trading,
    plan: board.plan,
    rounds: board.rounds.slice(-30),
    view: board.view,
    seenBuy: board.seenBuy,
    seenSell: board.seenSell,
    seenProfit: board.seenProfit,
    seenLoss: board.seenLoss,
    token: quote?.token || previous?.token || '',
    price: quote?.price ?? previous?.price ?? null,
    buy: quote?.buy ?? previous?.buy ?? null,
    sell: quote?.sell ?? previous?.sell ?? null
  }));
}

function readBoardState(expiry: string, strike: number, side: string): (Pick<StrikeBoard, 'trading' | 'plan' | 'rounds' | 'view' | 'seenBuy' | 'seenSell' | 'seenProfit' | 'seenLoss'> & { token: string; price: number | null; buy: number | null; sell: number | null }) | null {
  const raw = readUserItem(currentUserId(), boardStateKey(expiry, strike, side));
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<StrikeBoard> & { token?: string; price?: number | null; buy?: number | null; sell?: number | null };
    if (!value.plan || !value.view || !Array.isArray(value.rounds)) return null;
    return {
      trading: value.trading === true,
      plan: value.plan,
      rounds: value.rounds.filter((round) => round && (round.status === 'Hold' || round.status === 'Sold')),
      view: value.view,
      seenBuy: typeof value.seenBuy === 'number' ? value.seenBuy : null,
      seenSell: typeof value.seenSell === 'number' ? value.seenSell : null,
      seenProfit: typeof value.seenProfit === 'number' ? value.seenProfit : 2.5,
      seenLoss: typeof value.seenLoss === 'number' ? value.seenLoss : 2.5,
      token: typeof value.token === 'string' ? value.token : '',
      price: typeof value.price === 'number' ? value.price : null,
      buy: typeof value.buy === 'number' ? value.buy : null,
      sell: typeof value.sell === 'number' ? value.sell : null
    };
  } catch {
    return null;
  }
}

function emptyBoard(key: string, strike: number, side: 'CE' | 'PE'): StrikeBoard {
  return {
    key,
    strike,
    side,
    chart: 'candle',
    trading: false,
    bars: [],
    chartLoading: false,
    chartError: null,
    plan: emptyPlan(),
    rounds: [],
    view: { scenario: 'S1', note: 'Press Start trading to run this strike.', realized: 0 },
    seenBuy: null,
    seenSell: null,
    seenProfit: 2.5,
    seenLoss: 2.5
  };
}

function stepBoard(board: StrikeBoard, buy: number, sell: number, profitPercent: number, lossPercent: number, lots = 1, angelSell: number | null = null): StrikeBoard {
  const decision = decideLot(board.plan, buy, sell, lots, profitPercent, lossPercent);
  const entry = board.plan.open?.price ?? null;
  const soldAt = decision.action === 'sell' && angelSell != null && angelSell > 0 ? angelSell : decision.price;
  if (decision.action === 'sell' && angelSell != null && angelSell > 0) decision.plan.lastSell = angelSell;
  let rounds = board.rounds;
  const at = new Date().toISOString();
  if (decision.action === 'buy') {
    rounds = [...rounds, {
      at,
      buyPrice: decision.price,
      sellPrice: sell,
      profit: roundMoney(sell - decision.price),
      status: 'Hold',
      scenario: decision.scenario
    }];
  } else if (decision.action === 'hold' && decision.plan.open) {
    rounds = rounds.map((row, index) => index === rounds.length - 1 && row.status === 'Hold'
      ? { ...row, sellPrice: sell, profit: roundMoney(sell - row.buyPrice), scenario: decision.scenario }
      : row);
  } else if (decision.action === 'sell' && entry != null) {
    const profit = roundMoney(soldAt - entry);
    const hold = [...rounds].reverse().findIndex((row) => row.status === 'Hold');
    if (hold < 0) {
      rounds = [...rounds, { at, buyPrice: entry, sellPrice: soldAt, profit, status: 'Sold', scenario: decision.scenario }];
    } else {
      const index = rounds.length - 1 - hold;
      rounds = rounds.map((row, rowIndex) => rowIndex === index
        ? { ...row, sellPrice: soldAt, profit, status: 'Sold', scenario: decision.scenario }
        : row);
    }
  }
  return {
    ...board,
    plan: decision.plan,
    rounds,
    seenBuy: buy,
    seenSell: sell,
    seenProfit: profitPercent,
    seenLoss: lossPercent,
    view: { scenario: decision.scenario, note: decision.note, realized: decision.plan.realized }
  };
}

function numberFrom(event: Event): number {
  return Number((event.target as HTMLInputElement).value);
}

function roundMoney(value: number): number {
  return Number(value.toFixed(2));
}

function filterStrikes(rows: ChainRow[], query: string): ChainRow[] {
  const digits = query.replace(/\D/g, '');
  if (!digits) return rows;
  return rows.filter((row) => String(Math.round(row.strike)).includes(digits));
}

function expiryTime(value: string): number {
  const match = /^(\d{2})([A-Z]{3})(\d{4})$/.exec(value);
  if (!match) return 0;
  const month = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 }[match[2]] ?? 0;
  return Date.UTC(Number(match[3]), month, Number(match[1]));
}

function nearestStrike(rows: ChainRow[], futurePrice: number | undefined): number | null {
  if (futurePrice == null || rows.length === 0) return null;
  let strike = rows[0].strike;
  let gap = Math.abs(strike - futurePrice);
  for (const row of rows) {
    const next = Math.abs(row.strike - futurePrice);
    if (next < gap) {
      gap = next;
      strike = row.strike;
    }
  }
  return strike;
}
