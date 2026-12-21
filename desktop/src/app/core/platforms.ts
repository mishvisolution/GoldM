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

type LiveUser = Pick<UserProfile, 'allowAngel' | 'allowKotak' | 'liveAngel' | 'liveKotak' | 'liveTrading'>;

export function liveAngel(user: LiveUser | null | undefined): boolean {
  if (!user || user.allowAngel === false) return false;
  return user.liveAngel === true || (user.liveAngel == null && user.liveTrading === true);
}

export function liveKotak(user: LiveUser | null | undefined): boolean {
  if (!user || user.allowKotak === false) return false;
  return user.liveKotak === true || (user.liveKotak == null && user.liveTrading === true);
}

export function liveTradeLabel(user: LiveUser): string {
  const parts = [
    user.allowAngel !== false ? `Angel ${liveAngel(user) ? 'Live' : 'Paper'}` : '',
    user.allowKotak !== false ? `Kotak ${liveKotak(user) ? 'Live' : 'Paper'}` : ''
  ].filter(Boolean);
  return parts.join(' · ') || 'Paper';
}

export function reportPath(user: UserProfile | null | undefined): string {
  return allowsAngel(user) ? '/angel/report' : '/kotak/report';
}
