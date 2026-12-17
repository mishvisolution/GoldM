const OWNER_KEY = 'goldm_legacy_owner';

const LEGACY: Record<string, string> = {
  trade_settings: 'goldm_trade_settings',
  session: 'goldm_session',
  extra_regions: 'goldm_extra_regions',
  candle_seconds: 'goldm_candle_seconds',
  commodity: 'goldm_commodity'
};

export function currentUserId(): number | null {
  try {
    const raw = localStorage.getItem('goldm_user');
    if (!raw) return null;
    const id = Number(JSON.parse(raw).userId);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

export function readUserItem(userId: number | null, name: string): string | null {
  const key = scopedKey(userId, name);
  if (!key) return null;
  const own = localStorage.getItem(key);
  if (own != null) return own;
  return claimLegacy(userId!, name, key);
}

export function writeUserItem(userId: number | null, name: string, value: string): void {
  const key = scopedKey(userId, name);
  if (!key) return;
  localStorage.setItem(key, value);
}

export function canUseLegacy(userId: number): boolean {
  const owner = localStorage.getItem(OWNER_KEY);
  if (owner) return owner === String(userId);
  if (!hasLegacy()) return false;
  localStorage.setItem(OWNER_KEY, String(userId));
  return true;
}

function scopedKey(userId: number | null, name: string): string | null {
  if (userId == null) return null;
  return `goldm_u_${userId}_${name}`;
}

function claimLegacy(userId: number, name: string, key: string): string | null {
  const legacyName = LEGACY[name];
  if (!legacyName || !canUseLegacy(userId)) return null;
  const raw = localStorage.getItem(legacyName);
  if (raw == null) return null;
  localStorage.setItem(key, raw);
  return raw;
}

function hasLegacy(): boolean {
  return Object.values(LEGACY).some((key) => localStorage.getItem(key) != null)
    || localStorage.getItem('goldm_angel_client') != null
    || localStorage.getItem('goldm_angel_key') != null;
}

const signedIn = currentUserId();
if (signedIn != null && !localStorage.getItem(OWNER_KEY) && hasLegacy()) {
  localStorage.setItem(OWNER_KEY, String(signedIn));
}
