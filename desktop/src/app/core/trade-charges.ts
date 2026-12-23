export type ChargePlatform = 'Angel' | 'Kotak';

const EXCHANGE_RATE = 0.000418;
const SEBI_RATE = 0.000001;
const STAMP_RATE = 0.00003;
const CTT_RATE = 0.0005;
const GST_RATE = 0.18;

export function brokerageOf(platform: ChargePlatform): number {
  return platform === 'Kotak' ? 10 : 20;
}

export function optionCharges(platform: ChargePlatform, side: 'BUY' | 'SELL', premium: number, quantity: number): number {
  const qty = Math.max(1, quantity);
  const turnover = Math.max(0, premium) * qty;
  const brokerage = brokerageOf(platform);
  const exchange = money(turnover * EXCHANGE_RATE);
  const sebi = money(turnover * SEBI_RATE);
  const stamp = side === 'BUY' ? money(turnover * STAMP_RATE) : 0;
  const ctt = side === 'SELL' ? Math.round(turnover * CTT_RATE) : 0;
  const gst = money((brokerage + exchange + sebi) * GST_RATE);
  return money(brokerage + exchange + sebi + stamp + ctt + gst);
}

export function tradeQuantity(lots: number, lotSize: number): number {
  return Math.max(1, Math.round(lots) || 1) * Math.max(1, Math.round(lotSize) || 1);
}

export function tradeCharges(platform: ChargePlatform, buy: number, sell: number, lots: number, lotSize: number): number {
  const qty = tradeQuantity(lots, lotSize);
  return money(optionCharges(platform, 'BUY', buy, qty) + optionCharges(platform, 'SELL', sell, qty));
}

export function netUnitProfit(platform: ChargePlatform, buy: number, sell: number, lots: number, lotSize: number): number {
  const qty = tradeQuantity(lots, lotSize);
  return sell - buy - tradeCharges(platform, buy, sell, lots, lotSize) / qty;
}

export function netMarkSell(platform: ChargePlatform, buy: number, sell: number, lots: number, lotSize: number): number {
  return buy + netUnitProfit(platform, buy, sell, lots, lotSize);
}

function money(value: number): number {
  return Math.round(value * 100) / 100;
}
