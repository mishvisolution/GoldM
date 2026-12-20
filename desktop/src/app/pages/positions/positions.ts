import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, input, OnDestroy, OnInit, output, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AppBuys } from '../../core/app-buys';
import { AngelPosition, AngelService } from '../../core/angel.service';
import { KotakService } from '../../core/kotak.service';
import { DeskLock } from '../../core/desk-lock';

@Component({
  selector: 'app-positions',
  imports: [DatePipe, DecimalPipe],
  templateUrl: './positions.html',
  host: { '[class.is-dock]': 'docked()' }
})
export class PositionsPage implements OnInit, OnDestroy {
  readonly docked = input(false);
  readonly hide = output<void>();
  readonly angel = inject(AngelService);
  readonly kotak = inject(KotakService);
  readonly broker = signal<'angel' | 'kotak'>('angel');
  private readonly route = inject(ActivatedRoute);
  private readonly buys = inject(AppBuys);
  private readonly desk = inject(DeskLock);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly selling = signal('');
  readonly rows = signal<AngelPosition[]>([]);
  readonly updatedAt = signal<Date | null>(null);
  readonly openCount = computed(() => this.rows().filter((row) => row.netQty !== 0).length);
  readonly realised = computed(() => sum(this.rows(), (row) => row.realised));
  readonly unrealised = computed(() => sum(this.rows(), (row) => row.unrealised));
  readonly total = computed(() => sum(this.rows(), (row) => row.pnl));
  private timer: number | null = null;

  ngOnInit(): void {
    this.broker.set(this.route.snapshot.data['broker'] === 'kotak' ? 'kotak' : 'angel');
    this.route.data.subscribe((data) => {
      this.broker.set(data['broker'] === 'kotak' ? 'kotak' : 'angel');
      void this.reload();
    });
    void this.reload();
    this.timer = window.setInterval(() => void this.reload(false), 5000);
  }

  ngOnDestroy(): void {
    if (this.timer != null) window.clearInterval(this.timer);
  }

  async reload(showSpinner = true): Promise<void> {
    const useKotak = this.broker() === 'kotak';
    if (useKotak ? !this.kotak.connected() : !this.angel.connected()) {
      this.rows.set([]);
      this.error.set(useKotak ? 'Connect to Kotak Neo on Market to load positions.' : 'Connect to Angel One on Market to load positions.');
      return;
    }
    if (showSpinner) this.loading.set(true);
    this.error.set(null);
    try {
      const rows = useKotak ? await this.kotak.positions() : await this.angel.positions();
      this.rows.set(rows);
      if (!useKotak) {
        const open = new Set(rows.filter((row) => row.netQty > 0).map((row) => row.token));
        this.buys.retainOpen(open);
        this.desk.holding.set(this.buys.hasQty());
      }
      this.updatedAt.set(new Date());
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Positions could not be loaded.');
    } finally {
      this.loading.set(false);
    }
  }

  appQty(row: AngelPosition): number {
    return this.buys.qtyFor(row.token);
  }

  async sell(row: AngelPosition): Promise<void> {
    if (this.selling() || row.netQty <= 0) return;
    const ours = this.appQty(row);
    const units = ours > 0 ? Math.min(ours, row.netQty) : row.netQty;
    this.selling.set(row.token);
    this.error.set(null);
    try {
      if (this.broker() === 'kotak') await this.kotak.sellPosition(row, units);
      else await this.angel.sellPosition(row, units);
      await this.reload(false);
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'The sell could not be sent.');
    } finally {
      this.selling.set('');
    }
  }
}

function sum(rows: AngelPosition[], pick: (row: AngelPosition) => number): number {
  return rows.reduce((total, row) => total + pick(row), 0);
}

