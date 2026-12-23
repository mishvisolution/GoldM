import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { tap } from 'rxjs';
import { SessionStore } from './session.store';

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const session = inject(SessionStore);
  const router = inject(Router);
  const token = session.token();
  const authed = token
    ? request.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
    : request;

  return next(authed).pipe(
    tap({
      error: (error) => {
        if (error?.status === 401 && !request.url.includes('/api/auth/login') && !kotakBrokerMiss(request.url, error)) {
          session.clear();
          void router.navigate(['/login']);
        }
      }
    })
  );
};

function kotakBrokerMiss(url: string, error: { error?: unknown }): boolean {
  if (!url.includes('/api/kotak/')) return false;
  const message = error.error && typeof error.error === 'object' ? (error.error as { message?: unknown }).message : null;
  return typeof message === 'string' && message.includes('Connect to Kotak Neo first');
}
