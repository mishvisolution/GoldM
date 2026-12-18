import { AfterViewInit, Component, ElementRef, OnDestroy, effect, input, viewChild } from '@angular/core';
import { ColorType, IChartApi, IPriceLine, ISeriesApi, LineStyle, UTCTimestamp, createChart } from 'lightweight-charts';
import { PriceBar } from '../core/angel.service';

@Component({
  selector: 'app-price-chart',
  template: `<div class="price-chart" #host></div>`
})
export class PriceChart implements AfterViewInit, OnDestroy {
  readonly bars = input<PriceBar[]>([]);
  readonly mode = input<'candle' | 'line'>('candle');
  readonly span = input<'hour' | 'day'>('hour');
  readonly livePrice = input<number | null>(null);
  readonly buyPrice = input<number | null>(null);
  readonly sellPrice = input<number | null>(null);
  private readonly host = viewChild<ElementRef<HTMLDivElement>>('host');
  private chart: IChartApi | null = null;
  private series: ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | null = null;
  private buyLine: IPriceLine | null = null;
  private sellLine: IPriceLine | null = null;
  private fitted = '';

  constructor() {
    effect(() => this.draw(this.bars(), this.livePrice(), this.buyPrice(), this.sellPrice(), this.span()));
  }

  ngAfterViewInit(): void {
    const element = this.host()?.nativeElement;
    if (!element) return;
    this.chart = createChart(element, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: '#ffffff' },
        textColor: '#64748b',
        fontFamily: 'Segoe UI, sans-serif'
      },
      grid: {
        vertLines: { color: '#eef2f7' },
        horzLines: { color: '#eef2f7' }
      },
      rightPriceScale: { borderColor: '#e8eef5' },
      timeScale: { borderColor: '#e8eef5', timeVisible: true, secondsVisible: false }
    });
    this.series = this.mode() === 'line'
      ? this.chart.addLineSeries({ color: '#1f4e79', lineWidth: 2, priceLineVisible: true })
      : this.chart.addCandlestickSeries({
          upColor: '#16a34a',
          downColor: '#e11d48',
          borderVisible: false,
          wickUpColor: '#16a34a',
          wickDownColor: '#e11d48',
          priceLineVisible: true
        });
    this.draw(this.bars(), this.livePrice(), this.buyPrice(), this.sellPrice(), this.span());
  }

  ngOnDestroy(): void {
    this.chart?.remove();
  }

  private draw(bars: PriceBar[], live: number | null, buy: number | null, sell: number | null, span: 'hour' | 'day' = 'hour'): void {
    if (!this.series || !this.chart) return;
    const data = withLiveClose(bars, live);
    if (this.mode() === 'line') {
      (this.series as ISeriesApi<'Line'>).setData(data.map((bar) => ({
        time: bar.time as UTCTimestamp,
        value: bar.close
      })));
    } else {
      (this.series as ISeriesApi<'Candlestick'>).setData(data.map((bar) => ({
        time: bar.time as UTCTimestamp,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close
      })));
    }
    const fitKey = `${data.length}:${span}`;
    if (data.length && fitKey !== this.fitted) {
      this.fitted = fitKey;
      const last = data[data.length - 1].time;
      const from = last - (span === 'day' ? 86400 : 3600);
      if (data[0].time < from) {
        this.chart.timeScale().setVisibleRange({ from: from as UTCTimestamp, to: last as UTCTimestamp });
      } else {
        this.chart.timeScale().fitContent();
      }
    }
    this.syncQuotes(buy, sell);
  }

  private syncQuotes(buy: number | null, sell: number | null): void {
    if (!this.series) return;
    const candle = this.mode() === 'candle';
    const show = candle && (positive(buy) || positive(sell));
    this.series.applyOptions({ priceLineVisible: !show });
    this.buyLine = this.placeLine(this.buyLine, candle ? buy : null, '#16a34a', 'Buy');
    this.sellLine = this.placeLine(this.sellLine, candle ? sell : null, '#e11d48', 'Sell');
  }

  private placeLine(line: IPriceLine | null, price: number | null, color: string, title: string): IPriceLine | null {
    if (!this.series) return line;
    if (!positive(price)) {
      if (line) this.series.removePriceLine(line);
      return null;
    }
    const options = {
      price,
      color,
      lineWidth: 1 as const,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title,
      axisLabelColor: color,
      axisLabelTextColor: '#ffffff'
    };
    if (!line) return this.series.createPriceLine(options);
    line.applyOptions(options);
    return line;
  }
}

function positive(price: number | null): price is number {
  return price != null && price > 0;
}

function withLiveClose(bars: PriceBar[], live: number | null): PriceBar[] {
  if (!bars.length || live == null || !(live > 0)) return bars;
  const next = bars.map((bar) => ({ ...bar }));
  const last = next[next.length - 1];
  const bucket = Math.floor(Date.now() / 1000 / 300) * 300;
  if (bucket > last.time) {
    next.push({
      time: bucket,
      open: last.close,
      high: Math.max(last.close, live),
      low: Math.min(last.close, live),
      close: live
    });
    return next;
  }
  last.high = Math.max(last.high, live);
  last.low = Math.min(last.low, live);
  last.close = live;
  return next;
}
