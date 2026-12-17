import { HttpErrorResponse } from '@angular/common/http';

export const API_BASE = 'http://localhost:5080';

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
