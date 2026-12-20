import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { SessionStore } from './session.store';
import { allowsAngel, allowsKotak } from './platforms';

export const angelGuard: CanActivateFn = () => {
  if (allowsAngel(inject(SessionStore).user())) return true;
  return inject(Router).createUrlTree(['/dashboard']);
};

export const kotakGuard: CanActivateFn = () => {
  if (allowsKotak(inject(SessionStore).user())) return true;
  return inject(Router).createUrlTree(['/dashboard']);
};
