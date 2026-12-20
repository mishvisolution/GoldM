import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { authGuard } from './core/auth.guard';
import { leaveLiveTrade } from './core/desk-lock';
import { angelGuard, kotakGuard } from './core/platform.guard';
import { allowsAngel, reportPath } from './core/platforms';
import { SessionStore } from './core/session.store';

const reportRedirect: CanActivateFn = () => inject(Router).createUrlTree([reportPath(inject(SessionStore).user())]);
const positionsRedirect: CanActivateFn = () =>
  inject(Router).createUrlTree([allowsAngel(inject(SessionStore).user()) ? '/angel/positions' : '/kotak/positions']);

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./pages/login/login').then((m) => m.LoginPage)
  },
  {
    path: 'session-log',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/session-log/session-log').then((m) => m.SessionLogPage)
  },
  {
    path: 'trade-settings',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/trade-settings/trade-settings').then((m) => m.TradeSettingsPage)
  },
  {
    path: 'strike',
    canActivate: [authGuard, angelGuard],
    canDeactivate: [leaveLiveTrade],
    loadComponent: () => import('./pages/angel/angel').then((m) => m.AngelPage)
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/shell/shell').then((m) => m.ShellPage),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        loadComponent: () => import('./pages/dashboard/dashboard').then((m) => m.DashboardPage)
      },
      {
        path: 'capture',
        loadComponent: () => import('./pages/capture/capture').then((m) => m.CapturePage)
      },
      {
        path: 'logs',
        pathMatch: 'full',
        canActivate: [reportRedirect],
        loadComponent: () => import('./pages/redirect/redirect').then((m) => m.RedirectPage)
      },
      {
        path: 'positions',
        pathMatch: 'full',
        canActivate: [positionsRedirect],
        loadComponent: () => import('./pages/redirect/redirect').then((m) => m.RedirectPage)
      },
      { path: 'angel', pathMatch: 'full', redirectTo: 'angel/market' },
      {
        path: 'angel/market',
        canActivate: [angelGuard],
        canDeactivate: [leaveLiveTrade],
        loadComponent: () => import('./pages/angel/angel').then((m) => m.AngelPage)
      },
      {
        path: 'angel/positions',
        canActivate: [angelGuard],
        data: { broker: 'angel' },
        loadComponent: () => import('./pages/positions/positions').then((m) => m.PositionsPage)
      },
      {
        path: 'angel/report',
        canActivate: [angelGuard],
        data: { broker: 'angel' },
        loadComponent: () => import('./pages/logs/logs').then((m) => m.LogsPage)
      },
      { path: 'kotak', pathMatch: 'full', redirectTo: 'kotak/market' },
      {
        path: 'kotak/market',
        canActivate: [kotakGuard],
        canDeactivate: [leaveLiveTrade],
        loadComponent: () => import('./pages/kotak/kotak').then((m) => m.KotakPage)
      },
      {
        path: 'kotak/positions',
        canActivate: [kotakGuard],
        data: { broker: 'kotak' },
        loadComponent: () => import('./pages/positions/positions').then((m) => m.PositionsPage)
      },
      {
        path: 'kotak/report',
        canActivate: [kotakGuard],
        data: { broker: 'kotak' },
        loadComponent: () => import('./pages/logs/logs').then((m) => m.LogsPage)
      },
      {
        path: 'users',
        loadComponent: () => import('./pages/users/users').then((m) => m.UsersPage)
      }
    ]
  },
  { path: '**', redirectTo: '' }
];
