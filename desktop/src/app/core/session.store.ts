import { Injectable, signal } from '@angular/core';
import { UserProfile } from './models';

const TOKEN_KEY = 'goldm_token';
const USER_KEY = 'goldm_user';

function readUser(): UserProfile | null {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

@Injectable({ providedIn: 'root' })
export class SessionStore {
  readonly token = signal<string | null>(localStorage.getItem(TOKEN_KEY));
  readonly user = signal<UserProfile | null>(readUser());

  constructor() {
    window.addEventListener('storage', (event) => {
      if (event.key !== TOKEN_KEY && event.key !== USER_KEY) return;
      this.token.set(localStorage.getItem(TOKEN_KEY));
      this.user.set(readUser());
    });
  }

  set(token: string, user: UserProfile): void {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    this.token.set(token);
    this.user.set(user);
  }

  clear(): void {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    this.token.set(null);
    this.user.set(null);
  }
}
