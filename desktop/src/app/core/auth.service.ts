import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE } from './api';
import { LoginResponse, UserProfile } from './models';
import { SessionStore } from './session.store';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionStore);

  readonly user = this.session.user;

  async signIn(account: string, pin: string): Promise<void> {
    const machineId = await window.goldm?.machineId?.() ?? '';
    const response = await firstValueFrom(
      this.http.post<LoginResponse>(`${API_BASE}/api/auth/login`, { account, pin, machineId })
    );
    this.session.set(response.token, response.user);
  }

  async refresh(): Promise<void> {
    const token = this.session.token();
    if (!token) return;
    const user = await firstValueFrom(this.http.get<UserProfile>(`${API_BASE}/api/auth/me`));
    this.session.set(token, user);
  }

  angelSettings(): Promise<{ clientCode: string; apiKey: string; pin: string }> {
    return firstValueFrom(this.http.get<{ clientCode: string; apiKey: string; pin: string }>(`${API_BASE}/api/auth/angel`));
  }

  saveAngelSettings(body: { clientCode: string; apiKey: string; pin: string }): Promise<{ clientCode: string; apiKey: string; pin: string }> {
    return firstValueFrom(this.http.put<{ clientCode: string; apiKey: string; pin: string }>(`${API_BASE}/api/auth/angel`, body));
  }

  kotakSettings(): Promise<KotakSettingsBody> {
    return firstValueFrom(this.http.get<KotakSettingsBody>(`${API_BASE}/api/auth/kotak`));
  }

  saveKotakSettings(body: KotakSettingsBody): Promise<KotakSettingsBody> {
    return firstValueFrom(this.http.put<KotakSettingsBody>(`${API_BASE}/api/auth/kotak`, body));
  }

  tradeSettings(): Promise<TradeSettingsBody> {
    return firstValueFrom(this.http.get<TradeSettingsBody>(`${API_BASE}/api/auth/trade`));
  }

  saveTradeSettings(body: TradeSettingsBody): Promise<TradeSettingsBody> {
    return firstValueFrom(this.http.put<TradeSettingsBody>(`${API_BASE}/api/auth/trade`, body));
  }

  saveProfile(body: { displayName: string; email: string; phone: string; pin: string }): Promise<UserProfile> {
    return firstValueFrom(this.http.put<UserProfile>(`${API_BASE}/api/auth/me`, body)).then((user) => {
      const token = this.session.token();
      if (token) this.session.set(token, user);
      return user;
    });
  }

  users(): Promise<UserProfile[]> {
    return firstValueFrom(this.http.get<UserProfile[]>(`${API_BASE}/api/users`));
  }

  createUser(body: {
    displayName: string;
    userName: string;
    email: string;
    phone: string;
    pin: string;
    allowMultipleDevices: boolean;
    liveTrading: boolean;
    liveAngel: boolean;
    liveKotak: boolean;
    allowAngel: boolean;
    allowKotak: boolean;
    role: string;
    expiresOn: string;
  }): Promise<UserProfile> {
    return firstValueFrom(this.http.post<UserProfile>(`${API_BASE}/api/users`, body));
  }

  updateUser(id: number, body: {
    displayName: string;
    email: string;
    phone: string;
    pin: string;
    allowMultipleDevices: boolean;
    liveTrading: boolean;
    liveAngel: boolean;
    liveKotak: boolean;
    allowAngel: boolean;
    allowKotak: boolean;
    isActive: boolean;
    clearMachine: boolean;
    role: string;
    expiresOn: string;
    machineId: string;
  }): Promise<UserProfile> {
    return firstValueFrom(this.http.put<UserProfile>(`${API_BASE}/api/users/${id}`, body));
  }

  signOut(): void {
    this.session.clear();
  }
}

export interface KotakSettingsBody {
  mobile: string;
  ucc: string;
  accessToken: string;
  mpin: string;
}

export interface TradeSettingsBody {
  saved: boolean;
  lotSize: number;
  profitPercent: number;
  lossPercent: number;
  minutes: number;
  lotSize2: number;
  profit2Percent: number;
  loss2Percent: number;
  minutes2: number;
  lotSize3: number;
  profit3Percent: number;
  loss3Percent: number;
  minutes3: number;
  sellFirst?: number;
  sellLater?: number;
  sellAfterLoss?: number;
}
