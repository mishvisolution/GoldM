import { UserProfile } from './models';

export function allowsAngel(user: UserProfile | null | undefined): boolean {
  return user?.allowAngel !== false;
}

export function allowsKotak(user: UserProfile | null | undefined): boolean {
  return user?.allowKotak !== false;
}

export function platformLabel(user: Pick<UserProfile, 'allowAngel' | 'allowKotak'>): string {
  const names = [
    user.allowAngel !== false ? 'Angel One' : '',
    user.allowKotak !== false ? 'Kotak Neo' : ''
  ].filter(Boolean);
  return names.join(', ') || '—';
}

export function liveTradeLabel(user: Pick<UserProfile, 'liveTrading'>): string {
  return user.liveTrading ? 'Live' : 'Paper';
}

export function reportPath(user: UserProfile | null | undefined): string {
  return allowsAngel(user) ? '/angel/report' : '/kotak/report';
}
