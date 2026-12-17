import { Component, ElementRef, inject, OnInit, QueryList, signal, ViewChildren } from '@angular/core';
import { Router } from '@angular/router';
import { API_BASE, errorMessage } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { MarketService } from '../../core/market.service';
import { SessionStore } from '../../core/session.store';

@Component({
  selector: 'app-login',
  templateUrl: './login.html'
})
export class LoginPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly session = inject(SessionStore);
  private readonly market = inject(MarketService);
  private readonly router = inject(Router);

  @ViewChildren('pinBox') private pinBoxes!: QueryList<ElementRef<HTMLInputElement>>;

  readonly digits = signal(['', '', '', '']);
  readonly submitting = signal(false);
  readonly error = signal<string | null>(null);
  readonly apiOnline = signal<boolean | null>(null);

  ngOnInit(): void {
    if (this.session.token()) {
      void this.router.navigate(['/dashboard']);
      return;
    }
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
    if (next.every((digit) => digit.length === 1)) {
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

  async submit(): Promise<void> {
    const pin = this.digits().join('');
    if (pin.length !== 4 || this.submitting()) return;
    this.submitting.set(true);
    this.error.set(null);
    try {
      await this.auth.signIn(pin);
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
    if (digits.length === 4) void this.submit();
  }

  protected readonly apiBase = API_BASE;
}
