import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE } from './api';

@Injectable({ providedIn: 'root' })
export class AppUpdate {
  private readonly http = inject(HttpClient);

  readonly current = signal('');
  readonly available = signal<string | null>(null);
  readonly updating = signal(false);
  readonly percent = signal(0);
  readonly error = signal<string | null>(null);

  constructor() {
    window.goldm?.onUpdateProgress?.((progress) => {
      if (typeof progress.percent === 'number' && Number.isFinite(progress.percent)) {
        this.percent.set(Math.max(0, Math.min(100, Math.round(progress.percent))));
      }
    });
  }

  async check(): Promise<void> {
    if (!window.goldm?.appVersion) return;
    try {
      const current = (await window.goldm.appVersion()).trim();
      this.current.set(current);
      const release = await firstValueFrom(this.http.get<{ version: string }>(`${API_BASE}/api/app/version`));
      const latest = (release.version || '').trim();
      this.available.set(current && latest && compareVersions(latest, current) > 0 ? latest : null);
      this.error.set(null);
    } catch {
      this.available.set(null);
    }
  }

  async install(): Promise<void> {
    if (!window.goldm?.installUpdate || this.updating()) return;
    const next = this.available();
    const current = this.current();
    if (!next) return;
    const confirmed = window.confirm(`Update GoldM from ${current} to ${next}? GoldM will download the installer, close, and open the setup window.`);
    if (!confirmed) return;
    this.updating.set(true);
    this.percent.set(0);
    this.error.set(null);
    try {
      await window.goldm.installUpdate();
    } catch (error) {
      this.updating.set(false);
      this.percent.set(0);
      this.error.set(error instanceof Error ? error.message : 'The update could not be downloaded.');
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
