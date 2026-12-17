import { AfterViewInit, Component, ElementRef, OnDestroy, computed, effect, inject, viewChild } from '@angular/core';
import { CandlestickData, ColorType, createChart, IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import { Candle } from '../core/models';
import { TrackingService } from '../core/tracking.service';

@Component({
  selector: 'app-candle-chart',
  template: `<div class="chart-host" [class.is-hidden]="points().length === 0" #chartHost></div>`
})
export class CandleChart implements AfterViewInit, OnDestroy {
  private readonly tracking = inject(TrackingService);
  private readonly host = viewChild<ElementRef<HTMLDivElement>>('chartHost');
  private chart: IChartApi | null = null;
  private series: ISeriesApi<'Candlestick'> | null = null;
  private paintedCount = 0;

  readonly points = computed(() => mergeCandles(this.tracking.candles(), this.tracking.liveCandle()));

  constructor() {
    effect(() => {
      const data = this.points();
      if (this.series) this.paint(data);
    });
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
      timeScale: { borderColor: '#e8eef5', timeVisible: true, secondsVisible: true }
    });
    this.series = this.chart.addCandlestickSeries({
      upColor: '#16a34a',
      downColor: '#e11d48',
      borderVisible: false,
      wickUpColor: '#16a34a',
      wickDownColor: '#e11d48'
    });
    this.paint(this.points());
  }

  ngOnDestroy(): void {
    this.chart?.remove();
  }

  private paint(candles: Candle[]): void {
    if (!this.series || !this.chart) return;
    const data = toSeries(candles);
    this.series.setData(data);
    if (data.length && data.length !== this.paintedCount) {
      this.paintedCount = data.length;
      this.chart.timeScale().fitContent();
    }
  }
}

function mergeCandles(rows: Candle[], live: Candle | null): Candle[] {
  const merged = [...rows];
  if (live) {
    const stamp = Math.floor(new Date(live.openedAt).getTime() / 1000);
    const index = merged.findIndex((row) => Math.floor(new Date(row.openedAt).getTime() / 1000) === stamp);
    if (index >= 0) merged[index] = { ...merged[index], ...live, candleLogId: merged[index].candleLogId };
    else merged.push(live);
  }
  return merged.sort((left, right) => new Date(left.openedAt).getTime() - new Date(right.openedAt).getTime());
}

function toSeries(candles: Candle[]): CandlestickData[] {
  const unique = new Map<number, CandlestickData>();
  for (const candle of candles) {
    const time = Math.floor(new Date(candle.openedAt).getTime() / 1000);
    if (!Number.isFinite(time) || time <= 0) continue;
    unique.set(time, {
      time: time as UTCTimestamp,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close
    });
  }
  return [...unique.values()].sort((left, right) => Number(left.time) - Number(right.time));
}
