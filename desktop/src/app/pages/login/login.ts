import { Component, ElementRef, inject, OnInit, QueryList, signal, ViewChildren } from '@angular/core';
import { Router } from '@angular/router';
import { errorMessage } from '../../core/api';
import { AppUpdate } from '../../core/app-update';
import { AuthService } from '../../core/auth.service';
import { MarketService } from '../../core/market.service';
import { SessionStore } from '../../core/session.store';

@Component({
  selector: 'app-login',
  templateUrl: './login.html'
})
export class LoginPage implements OnInit {
  readonly updates = inject(AppUpdate);
  private readonly auth = inject(AuthService);
  private readonly session = inject(SessionStore);
  private readonly market = inject(MarketService);
  private readonly router = inject(Router);

  @ViewChildren('pinBox') private pinBoxes!: QueryList<ElementRef<HTMLInputElement>>;

  readonly account = signal('');
  readonly digits = signal(['', '', '', '']);
  readonly submitting = signal(false);
  readonly error = signal<string | null>(null);
  readonly apiOnline = signal<boolean | null>(null);
  readonly fullWidth = signal(false);

  ngOnInit(): void {
    if (this.session.token()) {
      void this.router.navigate(['/dashboard']);
      return;
    }
    void window.goldm?.setWindowMode?.('login');
    void this.updates.check();
    void this.market.health().then(
      () => this.apiOnline.set(true),
      () => this.apiOnline.set(false)
    );
  }

  onDigit(index: number, event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = input.value.replace(/\D/g, '');
    if (value.length > 1) {
      this.fill(value);
      return;
    }
    const next = [...this.digits()];
    next[index] = value;
    this.digits.set(next);
    input.value = value;
    if (value && index < 3) {
      this.pinBoxes.get(index + 1)?.nativeElement.focus();
    }
    if (next.every((digit) => digit.length === 1) && this.canSubmit()) {
      void this.submit();
    }
  }

  onKey(index: number, event: KeyboardEvent): void {
    if (event.key === 'Backspace' && !this.digits()[index] && index > 0) {
      this.pinBoxes.get(index - 1)?.nativeElement.focus();
    }
    if (event.key === 'Enter') {
      void this.submit();
    }
  }

  onPaste(event: ClipboardEvent): void {
    const text = event.clipboardData?.getData('text') ?? '';
    if (!/\d/.test(text)) return;
    event.preventDefault();
    this.fill(text);
  }

  canSubmit(): boolean {
    return this.account().trim().length >= 2 && this.digits().join('').length === 4;
  }

  text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  minimize(): void {
    window.goldm?.minimizeWindow();
  }

  zoom(): void {
    window.goldm?.endDrag();
    void window.goldm?.zoomWindow().then((filled) => this.fullWidth.set(!!filled));
  }

  closeApp(): void {
    window.goldm?.closeWindow();
  }

  titleDown(event: PointerEvent): void {
    if (event.button !== 0 || event.detail > 1) return;
    const target = event.target as HTMLElement;
    if (target.closest('button')) return;
    const header = event.currentTarget as HTMLElement;
    header.setPointerCapture(event.pointerId);
    const startX = event.screenX;
    const startY = event.screenY;
    const move = (ev: PointerEvent) => {
      window.goldm?.dragWindow(ev.screenX - startX, ev.screenY - startY);
    };
    const stop = () => {
      header.removeEventListener('pointermove', move);
      header.removeEventListener('pointerup', stop);
      window.goldm?.endDrag();
    };
    header.addEventListener('pointermove', move);
    header.addEventListener('pointerup', stop);
  }

  titleUp(): void {
    window.goldm?.endDrag();
  }

  async submit(): Promise<void> {
    const pin = this.digits().join('');
    if (!this.canSubmit() || this.submitting()) return;
    this.submitting.set(true);
    this.error.set(null);
    try {
      await this.auth.signIn(this.account().trim(), pin);
      await this.router.navigate(['/dashboard']);
    } catch (error) {
      this.error.set(errorMessage(error, 'Sign in failed.'));
      this.digits.set(['', '', '', '']);
      queueMicrotask(() => this.pinBoxes.first?.nativeElement.focus());
    } finally {
      this.submitting.set(false);
    }
  }

  private fill(raw: string): void {
    const digits = raw.replace(/\D/g, '').slice(0, 4).split('');
    const next = ['', '', '', ''];
    digits.forEach((digit, index) => {
      next[index] = digit;
    });
    this.digits.set(next);
    const focusAt = Math.min(digits.length, 3);
    queueMicrotask(() => this.pinBoxes.get(focusAt)?.nativeElement.focus());
    if (digits.length === 4 && this.canSubmit()) void this.submit();
  }
}
