import { Routes } from '@angular/router';
import { authGuard } from './core/auth.guard';
import { leaveLiveTrade } from './core/desk-lock';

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
    canActivate: [authGuard],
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
        loadComponent: () => import('./pages/logs/logs').then((m) => m.LogsPage)
      },
      {
        path: 'angel',
        canDeactivate: [leaveLiveTrade],
        loadComponent: () => import('./pages/angel/angel').then((m) => m.AngelPage)
      },
      {
        path: 'positions',
        loadComponent: () => import('./pages/positions/positions').then((m) => m.PositionsPage)
      },
      {
        path: 'users',
        loadComponent: () => import('./pages/users/users').then((m) => m.UsersPage)
      }
    ]
  },
  { path: '**', redirectTo: '' }
];
