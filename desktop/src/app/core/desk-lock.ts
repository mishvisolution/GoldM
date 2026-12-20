import { computed, inject, Injectable, signal } from '@angular/core';
import { CanDeactivateFn, RouterStateSnapshot } from '@angular/router';

@Injectable({ providedIn: 'root' })
export class DeskLock {
  readonly trading = signal(false);
  readonly holding = signal(false);
  readonly live = computed(() => this.trading() || this.holding());

  reason(): string {
    if (this.trading() && this.holding()) return 'Stop live trading and sell the open GoldM lot before leaving.';
    if (this.trading()) return 'Stop live trading before leaving Market.';
    return 'Sell the open GoldM lot before closing or leaving.';
  }

  allows(url: string): boolean {
    if (!this.holding()) return true;
    return url.startsWith('/angel') || url.startsWith('/kotak') || url.startsWith('/positions');
  }
}

export const leaveLiveTrade: CanDeactivateFn<{ detachRunning?: () => void }> = (component, _route, _state, next: RouterStateSnapshot) => {
  const url = next?.url ?? '';
  if (!url.startsWith('/angel') && !url.startsWith('/kotak')) component?.detachRunning?.();
  return inject(DeskLock).allows(url);
};
