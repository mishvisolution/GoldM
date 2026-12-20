import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { API_BASE, errorMessage } from '../../core/api';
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
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);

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
  readonly appVersion = signal('');
  readonly updateVersion = signal<string | null>(null);
  readonly updating = signal(false);
  readonly updateError = signal<string | null>(null);

  ngOnInit(): void {
    void this.load();
    void this.checkVersion();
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

  async installUpdate(): Promise<void> {
    if (!window.goldm?.installUpdate || this.updating()) return;
    const next = this.updateVersion();
    const current = this.appVersion();
    const confirmed = window.confirm(`Update GoldM from ${current} to ${next}? The app will close and the installer will open.`);
    if (!confirmed) return;
    this.updating.set(true);
    this.updateError.set(null);
    try {
      await window.goldm.installUpdate();
    } catch (error) {
      this.updating.set(false);
      this.updateError.set(error instanceof Error ? error.message : 'The update could not be downloaded.');
    }
  }

  private async checkVersion(): Promise<void> {
    if (!window.goldm?.appVersion) return;
    try {
      const current = (await window.goldm.appVersion()).trim();
      this.appVersion.set(current);
      const release = await firstValueFrom(this.http.get<{ version: string }>(`${API_BASE}/api/app/version`));
      const latest = (release.version || '').trim();
      if (current && latest && compareVersions(latest, current) > 0) this.updateVersion.set(latest);
    } catch {
      this.updateVersion.set(null);
    }
  }
}

function compareVersions(left: string, right: string): number {
  const a = left.split('.').map((part) => Number(part) || 0);
  const b = right.split('.').map((part) => Number(part) || 0);
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const gap = (a[index] ?? 0) - (b[index] ?? 0);
    if (gap !== 0) return gap > 0 ? 1 : -1;
  }
  return 0;
}
