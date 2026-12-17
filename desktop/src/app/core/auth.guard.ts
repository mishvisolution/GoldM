import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { SessionStore } from './session.store';

export const authGuard: CanActivateFn = () => {
  const session = inject(SessionStore);
  if (session.token()) {
    return true;
  }
  return inject(Router).createUrlTree(['/login']);
};
