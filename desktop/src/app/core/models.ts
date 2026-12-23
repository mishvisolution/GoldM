export interface UserProfile {
  userId: number;
  displayName: string;
  userName: string;
  email: string | null;
  phone: string | null;
  role: string;
  allowMultipleDevices: boolean;
  liveTrading: boolean;
  liveAngel: boolean;
  liveKotak: boolean;
  allowAngel: boolean;
  allowKotak: boolean;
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

export interface GoldNewsItem {
  title: string;
  source: string;
  feed: string;
  publishedAt: string | null;
  link: string;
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

export interface ReportSide {
  profit: number;
  loss: number;
  net: number;
  count: number;
}

export interface GoldmReportRow {
  id: string;
  source: string;
  boughtAt: string;
  soldAt: string | null;
  symbol: string;
  expiry: string;
  strike: number | null;
  side: string;
  lots: number;
  buyPrice: number;
  sellPrice: number | null;
  status: string;
  scenario: string;
  profit: number | null;
  live: boolean;
  platform?: string;
  buyOrderId?: string;
  sellOrderId?: string;
}

export interface AngelOrderRow {
  orderId: string;
  symbol: string;
  exchange: string;
  side: string;
  orderType: string;
  product: string;
  quantity: number;
  filledQty: number;
  price: number;
  averagePrice: number;
  status: string;
  orderedAt: string;
  strike: number | null;
  optionType: string;
  expiry: string;
  note: string;
}

export interface AngelFillRow {
  orderId: string;
  fillId: string;
  symbol: string;
  side: string;
  fillPrice: number;
  fillSize: number;
  filledAt: string;
  profit: number | null;
}

export interface TradeReport {
  from: string;
  to: string;
  goldm: { totals: ReportSide; rows: GoldmReportRow[] };
  angel: { totals: ReportSide; orders: AngelOrderRow[]; fills: AngelFillRow[] };
}

export interface MarketLotSave {
  clientKey: string;
  symbol: string;
  token: string;
  expiry: string;
  strike: number;
  side: string;
  lots: number;
  lotSize: number;
  boughtAt: string;
  soldAt: string | null;
  buyPrice: number;
  sellPrice: number | null;
  profit: number | null;
  status: string;
  scenario: string;
  live: boolean;
  platform?: string;
  buyOrderId?: string;
  sellOrderId?: string;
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
  onUpdateProgress?(callback: (progress: { received: number; total: number; percent: number | null }) => void): () => void;
  machineId(): Promise<string>;
  closePrivateWindows(): Promise<boolean>;
}

declare global {
  interface Window {
    goldm?: GoldmBridge;
  }
}
