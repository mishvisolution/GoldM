import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, input, OnDestroy, OnInit, output, signal } from '@angular/core';
import { AngelPosition, AngelService } from '../../core/angel.service';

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
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly rows = signal<AngelPosition[]>([]);
  readonly updatedAt = signal<Date | null>(null);
  readonly openCount = computed(() => this.rows().filter((row) => row.netQty !== 0).length);
  readonly realised = computed(() => sum(this.rows(), (row) => row.realised));
  readonly unrealised = computed(() => sum(this.rows(), (row) => row.unrealised));
  readonly total = computed(() => sum(this.rows(), (row) => row.pnl));
  private timer: number | null = null;

  ngOnInit(): void {
    void this.reload();
    this.timer = window.setInterval(() => void this.reload(false), 5000);
  }

  ngOnDestroy(): void {
    if (this.timer != null) window.clearInterval(this.timer);
  }

  async reload(showSpinner = true): Promise<void> {
    if (!this.angel.connected()) {
      this.rows.set([]);
      this.error.set('Connect to Angel One on Market to load positions.');
      return;
    }
    if (showSpinner) this.loading.set(true);
    this.error.set(null);
    try {
      this.rows.set(await this.angel.positions());
      this.updatedAt.set(new Date());
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Positions could not be loaded.');
    } finally {
      this.loading.set(false);
    }
  }
}

function sum(rows: AngelPosition[], pick: (row: AngelPosition) => number): number {
  return rows.reduce((total, row) => total + pick(row), 0);
}

