import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class RunningStrikes {
  private move: (() => void) | null = null;

  bind(move: () => void): void {
    this.move = move;
  }

  unbind(): void {
    this.move = null;
  }

  detach(): void {
    this.move?.();
  }
}
