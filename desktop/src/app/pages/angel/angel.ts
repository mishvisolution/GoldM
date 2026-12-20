import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, effect, ElementRef, inject, OnDestroy, OnInit, signal, ViewChild } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AngelPosition, AngelService, PriceBar } from '../../core/angel.service';
import { errorMessage } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { DeskLock } from '../../core/desk-lock';
import { RunningStrikes } from '../../core/running-strikes';
import { currentUserId, readUserItem, writeUserItem } from '../../core/user-store';
import { decideLot, emptyPlan, filterStep, FilterStep, LotPlan, TradeWindow } from '../../core/lot-plan';
import { MarketService } from '../../core/market.service';
import { ReportService } from '../../core/report.service';
import { Commodity, GoldMiniContract } from '../../core/models';
import { AlgoRound, AlgoView } from '../../core/strike-plan';
import { TradeSettings } from '../../core/trade-settings';
import { PriceChart } from '../../shared/price-chart';

interface ChainRow {
  strike: number;
  call: GoldMiniContract | null;
  put: GoldMiniContract | null;
}

type FilterKey = 'lotSize' | 'profit' | 'loss' | 'minutes' | 'lotSize2' | 'profit2' | 'loss2' | 'minutes2' | 'lotSize3' | 'profit3' | 'loss3' | 'minutes3';

interface StrikeFilter {
  lotSize: number | null;
  profit: number | null;
  loss: number | null;
  minutes: number | null;
  lotSize2: number | null;
  profit2: number | null;
  loss2: number | null;
  minutes2: number | null;
  lotSize3: number | null;
  profit3: number | null;
  loss3: number | null;
  minutes3: number | null;
}

interface StrikeBoard {
  key: string;
  strike: number;
  side: 'CE' | 'PE';
  chart: 'candle' | 'line';
  range: 'hour' | 'day';
  trading: boolean;
  bars: PriceBar[];
  chartLoading: boolean;
  chartError: string | null;
  plan: LotPlan;
  rounds: AlgoRound[];
  view: AlgoView;
  filter: StrikeFilter;
  filtersOpen: boolean;
  seenBuy: number | null;
  seenSell: number | null;
  seenProfit: number;
  seenLoss: number;
  seenStage: string;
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
  private readonly report = inject(ReportService);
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
  readonly filterRows: { key: FilterKey; label: string; step: string }[][] = [
    [
      { key: 'lotSize', label: 'Lot size', step: '1' },
      { key: 'profit', label: 'Profit %', step: '0.1' },
      { key: 'loss', label: 'Loss %', step: '0.1' },
      { key: 'minutes', label: 'Min', step: '1' }
    ],
    [
      { key: 'lotSize2', label: 'Lot size', step: '1' },
      { key: 'profit2', label: 'Profit %', step: '0.1' },
      { key: 'loss2', label: 'Loss %', step: '0.1' },
      { key: 'minutes2', label: 'Min', step: '1' }
    ],
    [
      { key: 'lotSize3', label: 'Lot size', step: '1' },
      { key: 'profit3', label: 'Profit %', step: '0.1' },
      { key: 'loss3', label: 'Loss %', step: '0.1' },
      { key: 'minutes3', label: 'Min', step: '1' }
    ]
  ];
  readonly visibleRows = computed(() => filterStrikes(this.rows(), this.strikeFilter()));
  readonly atm = computed(() => nearestStrike(this.rows(), this.angel.prices()[this.future()?.token ?? '']));

  private options: GoldMiniContract[] = [];
  private readonly sending = new Set<string>();
  private readonly acting = signal(0);
  private readonly clock = signal(Date.now());
  private readonly clockTimer = window.setInterval(() => this.clock.set(Date.now()), 1000);

  constructor() {
    effect(() => this.followBoards());
    effect(() => {
      const expiry = this.expiry();
      const live = this.liveTrading();
      if (!expiry) return;
      for (const board of this.boards()) {
        const contract = this.contractOf(board);
        if (!contract || board.rounds.length === 0) continue;
        this.report.rememberRounds(expiry, board.strike, board.side, contract, board.rounds, live);
      }
    });
    effect(() => {
      if (!this.popup() || !this.rememberReady) return;
      const board = this.boards()[0];
      const expiry = this.expiry();
      if (!board || !expiry) return;
      saveBoardState(expiry, board);
    });
    effect(() => {
      if (this.popup()) return;
      const expiry = this.expiry();
      if (!expiry) return;
      for (const board of this.boards()) saveBoardState(expiry, board);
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
    if (this.angel.connected()) {
      this.angel.resume();
    }
  }

  ngOnDestroy(): void {
    window.clearInterval(this.clockTimer);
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

  strikeValue(board: StrikeBoard, key: FilterKey): number {
    return filterNumber(board.filter[key], this.defaultFilter(key), key);
  }

  setBoardFilter(board: StrikeBoard, key: FilterKey, event: Event): void {
    const raw = Number((event.target as HTMLInputElement).value);
    this.patch(board.key, { filter: { ...board.filter, [key]: Number.isFinite(raw) ? raw : null } });
  }

  isSending(key: string): boolean {
    this.acting();
    return this.sending.has(key);
  }

  async sellHeld(board: StrikeBoard): Promise<void> {
    if (!board.plan.open || this.sending.has(board.key)) return;
    const contract = this.contractOf(board);
    const quote = contract ? this.angel.books()[contract.token]?.sell ?? null : null;
    const live = this.liveTrading();
    if (live) {
      if (!contract || !this.angel.connected()) {
        this.error.set('Connect to Angel One before selling this lot.');
        return;
      }
      const confirmed = window.confirm(`Sell the open lot on ${contract.symbol}? Trading stays on, and the next rise can buy a new lot.`);
      if (!confirmed) return;
    }
    this.sending.add(board.key);
    this.acting.update((count) => count + 1);
    try {
      let price = quote != null && quote > 0 ? quote : board.plan.open.price;
      if (live && contract) {
        const filled = await this.angel.sendOrder(contract, 'SELL', board.plan.open.lots);
        if (filled != null && filled > 0) price = filled;
      }
      this.boards.update((list) => list.map((item) => item.key === board.key ? closeHeld(item, price) : item));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The sell could not be sent.';
      this.error.set(message);
      this.angel.orderNote.set(message);
    } finally {
      this.sending.delete(board.key);
      this.acting.update((count) => count + 1);
    }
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

  setRange(board: StrikeBoard, range: 'hour' | 'day'): void {
    this.patch(board.key, { range });
  }

  filtersShown(board: StrikeBoard): boolean {
    return board.filtersOpen !== false;
  }

  toggleFilters(board: StrikeBoard): void {
    this.patch(board.key, { filtersOpen: board.filtersOpen === false });
  }

  liveTrading(): boolean {
    return this.auth.user()?.liveTrading === true && this.auth.user()?.allowAngel !== false;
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
      const lots = Math.max(0, Math.round(this.strikeValue(board, 'lotSize')));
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
      seenProfit: this.strikeValue(board, 'profit'),
      seenLoss: this.strikeValue(board, 'loss'),
      seenStage: 'flat',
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
        seenLoss: saved.seenLoss,
        filter: saved.filter,
        filtersOpen: saved.filtersOpen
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
    const now = this.clock();
    if (!this.popup()) window.goldm?.publishStrike({ prices, books });
    const live = this.liveTrading();
    let changed = false;
    const next = this.boards().map((board) => {
      const windows = this.windowsFor(board);
      if (!board.trading || this.sending.has(board.key)) return board;
      const contract = this.contractOf(board);
      const buy = contract ? books[contract.token]?.buy ?? null : null;
      const sell = contract ? books[contract.token]?.sell ?? null : null;
      if (buy == null || sell == null) {
        if (board.view.scenario === 'S0') return board;
        changed = true;
        return { ...board, view: { scenario: 'S0', note: 'S0. Waiting for a normal Buy and Sell quote.', realized: board.plan.realized } };
      }
      const step = openStep(board, now, windows);
      const active = step === 'filter2' ? windows[1] : step === 'filter3' ? windows[2] : windows[0];
      if (buy === board.seenBuy && sell === board.seenSell && active.profit === board.seenProfit && active.loss === board.seenLoss && step === board.seenStage) return board;
      const lots = live ? Math.max(0, Math.round(this.strikeValue(board, 'lotSize'))) : 1;
      const decision = decideLot(board.plan, buy, sell, lots, active.profit, active.loss, step === 'exit');
      if (live && (decision.action === 'buy' || decision.action === 'sell')) {
        if (!contract) {
          changed = true;
          return { ...board, view: { scenario: 'S0', note: 'S0. This strike has no contract to trade.', realized: board.plan.realized } };
        }
        this.sending.add(board.key);
        this.acting.update((count) => count + 1);
        void this.angel.sendOrder(contract, decision.action === 'buy' ? 'BUY' : 'SELL', decision.lots)
          .then((filled) => {
            this.boards.update((list) => list.map((item) =>
              item.key === board.key ? stepBoard(item, buy, sell, active.profit, active.loss, lots, filled, step === 'exit', step) : item
            ));
          })
          .catch((error) => {
            const message = error instanceof Error ? error.message : 'The Angel One order could not be sent.';
            this.error.set(message);
            this.angel.orderNote.set(message);
            this.boards.update((list) => list.map((item) => item.key === board.key && item.trading
              ? { ...item, seenBuy: buy, seenSell: sell, seenProfit: active.profit, seenLoss: active.loss, seenStage: step, view: { ...item.view, note: message } }
              : item));
          })
          .finally(() => {
            this.sending.delete(board.key);
            this.acting.update((count) => count + 1);
          });
        return board;
      }
      changed = true;
      return stepBoard(board, buy, sell, active.profit, active.loss, lots, null, step === 'exit', step);
    });
    if (changed) this.boards.set(next);
  }

  private windowsFor(board: StrikeBoard): TradeWindow[] {
    return [
      { profit: this.strikeValue(board, 'profit'), loss: this.strikeValue(board, 'loss'), minutes: this.strikeValue(board, 'minutes') },
      { profit: this.strikeValue(board, 'profit2'), loss: this.strikeValue(board, 'loss2'), minutes: this.strikeValue(board, 'minutes2') },
      { profit: this.strikeValue(board, 'profit3'), loss: this.strikeValue(board, 'loss3'), minutes: this.strikeValue(board, 'minutes3') }
    ];
  }

  private defaultFilter(key: FilterKey): number {
    const trade = this.trade;
    const values: Record<FilterKey, number> = {
      lotSize: trade.lotSize(),
      profit: trade.profitPercent(),
      loss: trade.lossPercent(),
      minutes: trade.minutes(),
      lotSize2: trade.lotSize2(),
      profit2: trade.profit2Percent(),
      loss2: trade.loss2Percent(),
      minutes2: trade.minutes2(),
      lotSize3: trade.lotSize3(),
      profit3: trade.profit3Percent(),
      loss3: trade.loss3Percent(),
      minutes3: trade.minutes3()
    };
    return values[key];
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
    filter: board.filter,
    filtersOpen: board.filtersOpen,
    token: quote?.token || previous?.token || '',
    price: quote?.price ?? previous?.price ?? null,
    buy: quote?.buy ?? previous?.buy ?? null,
    sell: quote?.sell ?? previous?.sell ?? null
  }));
}

function readBoardState(expiry: string, strike: number, side: string): (Pick<StrikeBoard, 'trading' | 'plan' | 'rounds' | 'view' | 'seenBuy' | 'seenSell' | 'seenProfit' | 'seenLoss' | 'filter' | 'filtersOpen'> & { token: string; price: number | null; buy: number | null; sell: number | null }) | null {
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
      filter: readFilter(value.filter),
      filtersOpen: value.filtersOpen !== false,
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
    range: 'hour',
    trading: false,
    bars: [],
    chartLoading: false,
    chartError: null,
    plan: emptyPlan(),
    rounds: [],
    view: { scenario: 'S1', note: 'Press Start trading to run this strike.', realized: 0 },
    filter: emptyFilter(),
    filtersOpen: true,
    seenBuy: null,
    seenSell: null,
    seenProfit: 2.5,
    seenLoss: 2.5,
    seenStage: 'flat'
  };
}

function emptyFilter(): StrikeFilter {
  return {
    lotSize: null, profit: null, loss: null, minutes: null,
    lotSize2: null, profit2: null, loss2: null, minutes2: null,
    lotSize3: null, profit3: null, loss3: null, minutes3: null
  };
}

function readFilter(value: Partial<StrikeFilter> | undefined): StrikeFilter {
  const filter = emptyFilter();
  if (!value) return filter;
  (Object.keys(filter) as FilterKey[]).forEach((key) => {
    const raw = value[key];
    filter[key] = typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
  });
  return filter;
}

function filterNumber(value: number | null, fallback: number, key: FilterKey): number {
  if (value == null || !Number.isFinite(value) || value < 0) return fallback;
  if (key.startsWith('profit') || key.startsWith('loss')) return Math.min(100, value);
  if (key.startsWith('minutes')) return Math.min(10000, value);
  return Math.min(100000, value);
}

function stepBoard(board: StrikeBoard, buy: number, sell: number, profitPercent: number, lossPercent: number, lots = 1, angelSell: number | null = null, exitNow = false, step: FilterStep | 'flat' = 'flat'): StrikeBoard {
  const decision = decideLot(board.plan, buy, sell, lots, profitPercent, lossPercent, exitNow);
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
    seenStage: step,
    view: { scenario: decision.scenario, note: `${stepLabel(step)}${decision.note}`, realized: decision.plan.realized }
  };
}

function openStep(board: StrikeBoard, now: number, windows: TradeWindow[]): FilterStep | 'flat' {
  if (!board.plan.open) return 'flat';
  const opened = openStamp(board) ?? now;
  return filterStep(Math.max(0, now - opened), windows);
}

function openStamp(board: StrikeBoard): number | null {
  if (typeof board.plan.open?.at === 'number' && board.plan.open.at > 0) return board.plan.open.at;
  const hold = [...board.rounds].reverse().find((row) => row.status === 'Hold');
  const parsed = hold ? Date.parse(hold.at) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function stepLabel(step: string): string {
  if (step === 'filter1') return 'Filter 1. ';
  if (step === 'filter2') return 'Filter 2. ';
  if (step === 'filter3') return 'Filter 3. ';
  return '';
}

function closeHeld(board: StrikeBoard, price: number): StrikeBoard {
  const entry = board.plan.open?.price ?? price;
  const profit = roundMoney(price - entry);
  let replaced = false;
  const rounds = [...board.rounds].reverse().map((row) => {
    if (!replaced && row.status === 'Hold') {
      replaced = true;
      return { ...row, sellPrice: price, profit, status: 'Sold' as const, scenario: 'S6' };
    }
    return row;
  }).reverse();
  const realized = roundMoney(board.plan.realized + profit);
  return {
    ...board,
    plan: { open: null, lastSell: price, realized, scenario: 'S6' },
    rounds: replaced ? rounds : [...rounds, { at: new Date().toISOString(), buyPrice: entry, sellPrice: price, profit, status: 'Sold', scenario: 'S6' }],
    seenBuy: null,
    seenSell: null,
    seenStage: 'flat',
    view: { scenario: 'S6', note: 'S6. Manual sell. Trading stays on, and the next rise can buy a new lot.', realized }
  };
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
