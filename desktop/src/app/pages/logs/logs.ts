import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { errorMessage } from '../../core/api';
import { TrackingService } from '../../core/tracking.service';
import { groupByDay } from '../../core/trade-days';

@Component({
  selector: 'app-logs',
  imports: [DatePipe, DecimalPipe],
  templateUrl: './logs.html'
})
export class LogsPage implements OnInit {
  readonly tracking = inject(TrackingService);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly days = computed(() => groupByDay(this.tracking.lotTrades()));

  ngOnInit(): void {
    void this.reload();
  }

  async reload(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      await this.tracking.refreshHistory();
    } catch (error) {
      this.error.set(errorMessage(error, 'The report could not be loaded.'));
    } finally {
      this.loading.set(false);
    }
  }
}
