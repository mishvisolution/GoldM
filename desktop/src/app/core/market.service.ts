import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE } from './api';
import { Candle, CaptureRegion, Commodity, DashboardSummary, GoldMiniChain, GoldNewsItem, LotTrade, PriceTick, SaveRegionRequest } from './models';

@Injectable({ providedIn: 'root' })
export class MarketService {
  private readonly http = inject(HttpClient);

  health(): Promise<{ status: string }> {
    return firstValueFrom(this.http.get<{ status: string }>(`${API_BASE}/api/health`));
  }

  regions(): Promise<CaptureRegion[]> {
    return firstValueFrom(this.http.get<CaptureRegion[]>(`${API_BASE}/api/regions`));
  }

  saveRegion(request: SaveRegionRequest): Promise<CaptureRegion> {
    return firstValueFrom(this.http.put<CaptureRegion>(`${API_BASE}/api/regions`, request));
  }

  commodities(): Promise<Commodity[]> {
    return firstValueFrom(this.http.get<Commodity[]>(`${API_BASE}/api/market/commodities`));
  }

  chain(name: string): Promise<GoldMiniChain> {
    return firstValueFrom(this.http.get<GoldMiniChain>(`${API_BASE}/api/market/chain`, { params: { name } }));
  }

  goldMini(): Promise<GoldMiniChain> {
    return this.chain('GOLDM');
  }

  goldNews(): Promise<GoldNewsItem[]> {
    return firstValueFrom(this.http.get<GoldNewsItem[]>(`${API_BASE}/api/ai/news`));
  }

  summary(): Promise<DashboardSummary> {
    return firstValueFrom(this.http.get<DashboardSummary>(`${API_BASE}/api/market/summary`));
  }

  ticks(take = 150): Promise<PriceTick[]> {
    return firstValueFrom(this.http.get<PriceTick[]>(`${API_BASE}/api/market/ticks`, { params: { take } }));
  }

  saveTick(body: { capturedAt: string; price: number; rawText: string; direction: string }): Promise<PriceTick> {
    return firstValueFrom(this.http.post<PriceTick>(`${API_BASE}/api/market/ticks`, body));
  }

  candles(take = 300): Promise<Candle[]> {
    return firstValueFrom(this.http.get<Candle[]>(`${API_BASE}/api/market/candles`, { params: { take } }));
  }

  saveCandle(body: {
    openedAt: string;
    closedAt: string;
    intervalSeconds: number;
    open: number;
    high: number;
    low: number;
    close: number;
    direction: string;
  }): Promise<Candle> {
    return firstValueFrom(this.http.post<Candle>(`${API_BASE}/api/market/candles`, body));
  }

  lotTrades(take = 500): Promise<LotTrade[]> {
    return firstValueFrom(this.http.get<LotTrade[]>(`${API_BASE}/api/market/lot-trades`, { params: { take } }));
  }

  openLot(body: { boughtAt: string; buyPrice: number; sellPrice: number; scenario: string }): Promise<LotTrade> {
    return firstValueFrom(this.http.post<LotTrade>(`${API_BASE}/api/market/lot-trades/buy`, body));
  }

  markLot(body: { sellPrice: number }): Promise<LotTrade> {
    return firstValueFrom(this.http.post<LotTrade>(`${API_BASE}/api/market/lot-trades/hold`, body));
  }

  closeLot(body: { soldAt: string; sellPrice: number; scenario: string }): Promise<LotTrade> {
    return firstValueFrom(this.http.post<LotTrade>(`${API_BASE}/api/market/lot-trades/sell`, body));
  }
}
