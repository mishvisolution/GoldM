import { HttpErrorResponse } from '@angular/common/http';

function desktopApiBase(): string | null {
  if (typeof window === 'undefined') return null;
  const value = window.goldm?.apiBase;
  return value && value.trim() ? value.trim().replace(/\/$/, '') : null;
}

export const API_BASE = desktopApiBase() ?? 'http://localhost:5080';

export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof HttpErrorResponse) {
    const message = error.error && typeof error.error === 'object' ? error.error.message : null;
    if (typeof message === 'string' && message.trim()) {
      return message;
    }
    if (error.status === 0) {
      return 'The GoldM API is not running. Start it, then try again.';
    }
  }
  return fallback;
}
