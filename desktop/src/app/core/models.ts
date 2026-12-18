export interface UserProfile {
  userId: number;
  displayName: string;
  userName: string;
  email: string | null;
  phone: string | null;
  role: string;
  allowMultipleDevices: boolean;
  liveTrading: boolean;
  boundMachineId: string | null;
  isActive: boolean;
  expiresOn: string | null;
}

export interface LoginResponse {
  token: string;
  user: UserProfile;
}

export type RegionKind = 'Buy' | 'Sell' | 'Chart';

export interface CaptureRegion {
  regionId: number;
  regionType: RegionKind | 'Value';
  screenX: number;
  screenY: number;
  width: number;
  height: number;
  scaleFactor: number;
  updatedAt: string;
}

export interface SaveRegionRequest {
  regionType: RegionKind;
  screenX: number;
  screenY: number;
  width: number;
  height: number;
  scaleFactor: number;
}

export interface PriceTick {
  priceTickId: number;
  capturedAt: string;
  price: number | null;
  rawText: string | null;
  direction: 'Bull' | 'Bear' | 'Unknown';
}

export interface Candle {
  candleLogId: number;
  openedAt: string;
  closedAt: string;
  intervalSeconds: number;
  open: number;
  high: number;
  low: number;
  close: number;
  direction: 'Bull' | 'Bear' | 'Unknown';
  source: string;
}

export interface DashboardSummary {
  lastPrice: number | null;
  lastDirection: string | null;
  lastCapturedAt: string | null;
  ticksToday: number;
  candlesToday: number;
  lastCandle: Candle | null;
}

export interface Commodity {
  code: string;
  name: string;
}

export interface GoldMiniContract {
  token: string;
  symbol: string;
  expiry: string;
  strike: number;
  lotSize: number;
  right: 'CE' | 'PE' | 'FUT';
}

export interface GoldMiniChain {
  future: GoldMiniContract | null;
  options: GoldMiniContract[];
}

export interface LotTrade {
  lotTradeId: number;
  boughtAt: string;
  soldAt: string | null;
  buyPrice: number;
  sellPrice: number | null;
  lots: number;
  profit: number | null;
  status: string;
  scenario: string;
}

export interface RegionRect {
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
}

export interface CaptureResult {
  buyPng: string | null;
  sellPng: string | null;
  chartPng: string | null;
  scaleFactor: number;
}

export type DrawKind = 'buy' | 'sell' | 'chart' | 'buyLot' | 'placeBuy' | 'sellLot' | 'placeSell';

export interface RegionSelection {
  buy: RegionRect | null;
  sell: RegionRect | null;
  chart: RegionRect | null;
}

export interface DrawnRegion extends RegionRect {
  kind: DrawKind;
}

export interface StrikeWindowSession {
  clientCode: string;
  apiKey: string;
  jwt: string;
  feedToken: string;
}

export interface StrikeFeed {
  prices: Record<string, number>;
  books: Record<string, { buy: number | null; sell: number | null }>;
}

export interface StrikeWindowRequest {
  strike: number;
  side: 'CE' | 'PE';
  expiry: string;
  chart: 'candle' | 'line';
  trading?: boolean;
  session: StrikeWindowSession | null;
}

export interface GoldmBridge {
  isDesktop: true;
  apiBase?: string;
  pickRegions(): Promise<RegionSelection | null>;
  capture(regions: { buy?: RegionRect | null; sell?: RegionRect | null; chart?: RegionRect | null }): Promise<CaptureResult>;
  setAlwaysOnTop(enabled: boolean): Promise<boolean>;
  onAlwaysOnTop?(callback: (enabled: boolean) => void): () => void;
  enterCapture(): Promise<boolean>;
  exitCapture(): Promise<boolean>;
  revealWindow(): Promise<boolean>;
  armDraw(kind: DrawKind | null): void;
  showMasks(regions: DrawnRegion[]): void;
  clickPoint(x: number, y: number): Promise<boolean>;
  fillPoint(x: number, y: number, text: string): Promise<boolean>;
  onRegionDrawn(callback: (region: DrawnRegion) => void): () => void;
  openPopup(name: 'log' | 'settings'): Promise<boolean>;
  openStrike(request: StrikeWindowRequest): Promise<boolean>;
  strikeSession(): Promise<StrikeWindowSession | null>;
  publishStrike(feed: StrikeFeed): void;
  onStrikeFeed(callback: (feed: StrikeFeed) => void): () => void;
  onStrikeRefresh(callback: () => void): () => void;
  setStrikeBusy(trading: boolean): void;
  closeWindow(): void;
  minimizeWindow(): void;
  zoomWindow(): Promise<boolean>;
  setWindowMode?(mode: 'login' | 'desk'): Promise<boolean>;
  dragWindow(dx: number, dy: number): void;
  endDrag(): void;
  appVersion(): Promise<string>;
  installUpdate(): Promise<boolean>;
  machineId(): Promise<string>;
  closePrivateWindows(): Promise<boolean>;
}

declare global {
  interface Window {
    goldm?: GoldmBridge;
  }
}
