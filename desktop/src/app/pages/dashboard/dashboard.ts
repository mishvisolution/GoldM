import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { errorMessage } from '../../core/api';
import { AppUpdate } from '../../core/app-update';
import { AuthService } from '../../core/auth.service';
import { reportPath } from '../../core/platforms';
import { TrackingService } from '../../core/tracking.service';
import { groupByDay, sumProfit, todayKey } from '../../core/trade-days';

@Component({
  selector: 'app-dashboard',
  imports: [DecimalPipe, DatePipe, RouterLink],
  templateUrl: './dashboard.html'
})
export class DashboardPage implements OnInit {
  readonly tracking = inject(TrackingService);
  readonly updates = inject(AppUpdate);
  private readonly auth = inject(AuthService);

  readonly displayName = computed(() => this.auth.user()?.displayName || 'there');
  readonly reportLink = computed(() => reportPath(this.auth.user()));
  readonly today = new Date();
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly days = computed(() => groupByDay(this.tracking.lotTrades()));
  readonly todayTrades = computed(() => this.days().find((day) => day.key === todayKey())?.trades ?? []);
  readonly todayProfit = computed(() => sumProfit(this.todayTrades()));
  readonly todayCount = computed(() => this.todayTrades().length);
  readonly closedCount = computed(() => this.tracking.lotTrades().filter((trade) => trade.soldAt).length);
  readonly totalProfit = computed(() => sumProfit(this.tracking.lotTrades().filter((trade) => trade.profit != null)));
  readonly openTrade = computed(() => this.tracking.lotTrades().find((trade) => !trade.soldAt) ?? null);
  ngOnInit(): void {
    void this.load();
    void this.updates.check();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      await this.tracking.refreshHistory();
    } catch (error) {
      this.error.set(errorMessage(error, 'Dashboard figures could not be loaded.'));
    } finally {
      this.loading.set(false);
    }
  }

  installUpdate(): Promise<void> {
    return this.updates.install();
  }
}
