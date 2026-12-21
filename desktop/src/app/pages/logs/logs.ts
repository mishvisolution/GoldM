import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, effect, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AngelService } from '../../core/angel.service';
import { KotakService } from '../../core/kotak.service';
import { errorMessage } from '../../core/api';
import { AngelFillRow, AngelOrderRow, GoldmReportRow, ReportSide } from '../../core/models';
import { ReportService } from '../../core/report.service';

@Component({
  selector: 'app-logs',
  imports: [DatePipe, DecimalPipe],
  templateUrl: './logs.html'
})
export class LogsPage implements OnInit {
  private readonly report = inject(ReportService);
  readonly angel = inject(AngelService);
  readonly kotak = inject(KotakService);
  readonly broker = signal<'angel' | 'kotak'>('angel');
  private readonly route = inject(ActivatedRoute);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly angelNote = signal<string | null>(null);
  readonly fromDate = signal(shiftDay(-29));
  readonly toDate = signal(todayInput());
  readonly goldmRows = signal<GoldmReportRow[]>([]);
  readonly goldmTotals = signal<ReportSide>(emptySide());
  readonly angelOrders = signal<AngelOrderRow[]>([]);
  readonly angelFills = signal<AngelFillRow[]>([]);
  readonly angelTotals = signal<ReportSide>(emptySide());
  readonly kotakNote = signal<string | null>(null);
  readonly kotakOrders = signal<AngelOrderRow[]>([]);
  readonly kotakFills = signal<AngelFillRow[]>([]);
  readonly kotakTotals = signal<ReportSide>(emptySide());
  private reportReady = false;
  private reloadTicket = 0;

  constructor() {
    effect(() => {
      this.angel.connected();
      this.kotak.connected();
      if (this.reportReady) void this.reload();
    });
    this.route.data.subscribe((data) => {
      this.broker.set(data['broker'] === 'kotak' ? 'kotak' : 'angel');
      if (this.reportReady) void this.reload();
    });
  }

  ngOnInit(): void {
    this.broker.set(this.route.snapshot.data['broker'] === 'kotak' ? 'kotak' : 'angel');
    this.reportReady = true;
    void this.reload();
  }

  setFrom(event: Event): void {
    this.fromDate.set((event.target as HTMLInputElement).value || todayInput());
  }

  setTo(event: Event): void {
    this.toDate.set((event.target as HTMLInputElement).value || todayInput());
  }

  showToday(): void {
    const today = todayInput();
    this.fromDate.set(today);
    this.toDate.set(today);
    void this.reload();
  }

  showYesterday(): void {
    const day = shiftDay(-1);
    this.fromDate.set(day);
    this.toDate.set(day);
    void this.reload();
  }

  async reload(): Promise<void> {
    const range = dayRange(this.fromDate(), this.toDate());
    if (!range) {
      this.error.set('Choose a from date and a to date.');
      return;
    }
    const ticket = ++this.reloadTicket;
    this.loading.set(true);
    this.error.set(null);
    this.angelNote.set(null);
    this.kotakNote.set(null);
    try {
      await this.report.importLocalRounds().catch(() => undefined);
      if (ticket !== this.reloadTicket) return;
      if (this.broker() === 'kotak') await this.loadKotak(range.from, range.to, ticket);
      else await this.loadAngel(range.from, range.to, ticket);
    } catch (error) {
      if (ticket !== this.reloadTicket) return;
      this.error.set(errorMessage(error, 'The report could not be loaded.'));
    } finally {
      if (ticket === this.reloadTicket) this.loading.set(false);
    }
  }

  private async loadAngel(from: Date, to: Date, ticket: number): Promise<void> {
    await this.loadBroker('Angel', from, to, ticket, this.angel.connected(), 'Angel One');
  }

  private async loadKotak(from: Date, to: Date, ticket: number): Promise<void> {
    await this.loadBroker('Kotak', from, to, ticket, this.kotak.connected(), 'Kotak Neo');
  }

  private async loadBroker(platform: 'Angel' | 'Kotak', from: Date, to: Date, ticket: number, connected: boolean, label: string): Promise<void> {
    const orders = platform === 'Kotak' ? this.kotakOrders : this.angelOrders;
    const fills = platform === 'Kotak' ? this.kotakFills : this.angelFills;
    const totals = platform === 'Kotak' ? this.kotakTotals : this.angelTotals;
    const note = platform === 'Kotak' ? this.kotakNote : this.angelNote;
    this.goldmRows.set([]);
    this.goldmTotals.set(emptySide());
    orders.set([]);
    fills.set([]);
    totals.set(emptySide());
    let live: { totals: ReportSide; orders: AngelOrderRow[]; fills: AngelFillRow[] } | null = null;
    if (connected) {
      try {
        live = platform === 'Kotak' ? await this.report.loadKotak(from, to) : await this.report.loadAngel(from, to);
      } catch (error) {
        if (ticket !== this.reloadTicket) return;
        note.set(error instanceof Error ? error.message : `${label} order history could not be loaded.`);
      }
    }
    if (ticket !== this.reloadTicket) return;
    const saved = await this.report.load(from, to, platform);
    if (ticket !== this.reloadTicket) return;
    this.goldmRows.set(saved.goldm.rows);
    this.goldmTotals.set(saved.goldm.totals);
    const bookOrders = saved.angel.orders.length > 0 ? saved.angel.orders : (live?.orders ?? []);
    const bookFills = saved.angel.fills.length > 0 ? saved.angel.fills : (live?.fills ?? []);
    orders.set(bookOrders);
    fills.set(bookFills);
    totals.set(saved.angel.orders.length > 0 ? saved.angel.totals : (live?.totals ?? saved.angel.totals));
    if (bookOrders.length === 0) {
      note.set(connected ? emptyBookNote(label, this.fromDate(), this.toDate()) : `Connect to ${label} to refresh today's order history. Trades taken in GoldM stay saved here.`);
    }
  }

}

function emptySide(): ReportSide {
  return { profit: 0, loss: 0, net: 0, count: 0 };
}

function todayInput(now = new Date()): string {
  return dayInput(now);
}

function shiftDay(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return dayInput(date);
}

function dayInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function emptyBookNote(label: string, from: string, to: string): string {
  const today = todayInput();
  if (from === to && from !== today) {
    return `${label} has no saved orders for ${showDay(from)}. The broker book only includes the current trading day, so an earlier day stays here only after it was loaded once.`;
  }
  return `${label} returned no orders for these dates. The broker book only includes the current trading day.`;
}

function showDay(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function dayRange(from: string, to: string): { from: Date; to: Date } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return null;
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return null;
  end.setDate(end.getDate() + 1);
  return { from: start, to: end };
}
