import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, effect, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AngelService } from '../../core/angel.service';
import { KotakService } from '../../core/kotak.service';
import { errorMessage } from '../../core/api';
import { AngelFillRow, AngelOrderRow, ReportSide } from '../../core/models';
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
    this.angelOrders.set([]);
    this.angelFills.set([]);
    this.angelTotals.set(emptySide());
    if (!this.angel.connected()) {
      this.angelNote.set('Connect to Angel One to load order history.');
      return;
    }
    try {
      const angel = await this.report.loadAngel(from, to);
      if (ticket !== this.reloadTicket) return;
      this.angelOrders.set(angel.orders);
      this.angelFills.set(angel.fills);
      this.angelTotals.set(angel.totals);
      if (angel.orders.length === 0) {
        this.angelNote.set(emptyBookNote(this.fromDate(), this.toDate()));
      }
    } catch (error) {
      if (ticket !== this.reloadTicket) return;
      this.angelNote.set(error instanceof Error ? error.message : 'Angel One order history could not be loaded.');
    }
  }

  private async loadKotak(from: Date, to: Date, ticket: number): Promise<void> {
    this.kotakOrders.set([]);
    this.kotakFills.set([]);
    this.kotakTotals.set(emptySide());
    if (!this.kotak.connected()) {
      this.kotakNote.set('Connect to Kotak Neo to load order history.');
      return;
    }
    try {
      const kotak = await this.report.loadKotak(from, to);
      if (ticket !== this.reloadTicket) return;
      this.kotakOrders.set(kotak.orders);
      this.kotakFills.set(kotak.fills);
      this.kotakTotals.set(kotak.totals);
      if (kotak.orders.length === 0) {
        this.kotakNote.set(emptyKotakNote(this.fromDate(), this.toDate()));
      }
    } catch (error) {
      if (ticket !== this.reloadTicket) return;
      this.kotakNote.set(error instanceof Error ? error.message : 'Kotak Neo order history could not be loaded.');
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

function emptyKotakNote(from: string, to: string): string {
  const today = todayInput();
  if (from === to && from !== today) {
    return `Kotak Neo returned no orders for ${showDay(from)}. The order book only includes the current trading day, and that earlier day is no longer in it.`;
  }
  return 'Kotak Neo returned no orders for these dates. The order book only includes the current trading day.';
}

function emptyBookNote(from: string, to: string): string {
  const today = todayInput();
  if (from === to && from !== today) {
    return `Angel One returned no orders for ${showDay(from)}. The order book only includes the current trading day, and that earlier day is no longer in it.`;
  }
  return 'Angel One returned no orders for these dates. The order book only includes the current trading day.';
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
