import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { errorMessage } from '../../core/api';
import { MarketService } from '../../core/market.service';
import { DrawnRegion, DrawKind, RegionKind, RegionRect } from '../../core/models';
import { TrackingService } from '../../core/tracking.service';

@Component({
  selector: 'app-capture',
  imports: [DecimalPipe],
  templateUrl: './capture.html'
})
export class CapturePage implements OnInit, OnDestroy {
  private readonly market = inject(MarketService);
  private readonly router = inject(Router);
  readonly tracking = inject(TrackingService);

  readonly armed = signal<DrawKind | null>(null);
  readonly elapsed = signal('00:00:00');
  readonly message = signal<string | null>(null);
  readonly buyClickIn = signal<number | null>(null);
  readonly canStart = computed(() => !!this.tracking.buyRegion() && !!this.tracking.sellRegion());
  private clock: number | null = null;
  private buyClick: number | null = null;
  private stopListen: (() => void) | null = null;

  ngOnInit(): void {
    if (window.goldm?.isDesktop) {
      this.stopListen = window.goldm.onRegionDrawn((region) => this.applyDrawn(region));
      void window.goldm.enterCapture().then(() => this.syncMasks());
    } else {
      this.message.set('Open GoldM in the desktop window.');
    }
  }

  ngOnDestroy(): void {
    this.stopListen?.();
    this.clearClock();
    this.clearBuyClick();
    if (window.goldm?.isDesktop) {
      window.goldm.armDraw(null);
    }
  }

  back(): void {
    void this.router.navigate(['/dashboard']);
  }

  arm(kind: DrawKind): void {
    const next = this.armed() === kind ? null : kind;
    this.armed.set(next);
    if (!this.tracking.running()) this.showCurrentMasks();
    window.goldm?.armDraw(next);
  }

  async start(): Promise<void> {
    if (!this.canStart()) {
      this.message.set('Mark Buy and Sell on Chrome, then press Start.');
      return;
    }
    this.message.set(null);
    try {
      await this.saveMarked();
      await this.tracking.beginSession();
      this.clearMasks();
      window.goldm?.armDraw(null);
      this.armed.set(null);
      await new Promise((resolve) => setTimeout(resolve, 200));
      this.tracking.start();
      if (this.tracking.error()) {
        this.message.set(this.tracking.error());
        return;
      }
      this.elapsed.set('00:00:00');
      this.tickClock();
      this.clock = window.setInterval(() => this.tickClock(), 1000);
      this.tracking.persistClickRegions();
      this.openLog();
    } catch (error) {
      this.message.set(errorMessage(error, 'Could not start the session.'));
    }
  }

  stop(): void {
    this.tracking.stop();
    this.clearClock();
    this.clearBuyClick();
    this.armed.set(null);
    window.goldm?.armDraw(null);
    this.syncMasks();
  }

  openLog(): void {
    void window.goldm?.openPopup('log');
  }

  marked(kind: DrawKind): boolean {
    if (kind === 'buy') return !!this.tracking.buyRegion();
    if (kind === 'sell') return !!this.tracking.sellRegion();
    if (kind === 'buyLot') return !!this.tracking.buyLotRegion();
    if (kind === 'placeBuy') return !!this.tracking.placeBuyRegion();
    if (kind === 'sellLot') return !!this.tracking.sellLotRegion();
    if (kind === 'placeSell') return !!this.tracking.placeSellRegion();
    return !!this.tracking.chartRegion();
  }

  private clearMasks(): void {
    window.goldm?.showMasks([]);
  }

  private showCurrentMasks(): void {
    const masks = [
      this.asMask('buy', this.tracking.buyRegion()),
      this.asMask('sell', this.tracking.sellRegion()),
      this.asMask('buyLot', this.tracking.buyLotRegion()),
      this.asMask('placeBuy', this.tracking.placeBuyRegion()),
      this.asMask('sellLot', this.tracking.sellLotRegion()),
      this.asMask('placeSell', this.tracking.placeSellRegion())
    ].filter((region): region is DrawnRegion => !!region);
    window.goldm?.showMasks(masks);
  }

  private asMask(kind: DrawnRegion['kind'], rect: RegionRect | null): DrawnRegion | null {
    if (!rect) return null;
    return { kind, ...rect };
  }

  private applyDrawn(region: DrawnRegion): void {
    this.armed.set(null);
    const rect: RegionRect = {
      x: region.x,
      y: region.y,
      width: region.width,
      height: region.height,
      scaleFactor: region.scaleFactor || 1
    };
    if (region.kind === 'buy') this.tracking.buyRegion.set(rect);
    if (region.kind === 'sell') this.tracking.sellRegion.set(rect);
    if (region.kind === 'chart') this.tracking.chartRegion.set(rect);
    if (region.kind === 'buyLot' || region.kind === 'placeBuy' || region.kind === 'sellLot' || region.kind === 'placeSell') {
      this.tracking.rememberDraw(region.kind, rect);
    }
    this.syncMasks();
  }

  private syncMasks(): void {
    if (this.tracking.running()) {
      this.clearMasks();
      return;
    }
    this.showCurrentMasks();
  }

  private async saveMarked(): Promise<void> {
    const pairs: { kind: RegionKind; rect: RegionRect | null }[] = [
      { kind: 'Buy', rect: this.tracking.buyRegion() },
      { kind: 'Sell', rect: this.tracking.sellRegion() },
      { kind: 'Chart', rect: this.tracking.chartRegion() }
    ];
    for (const pair of pairs) {
      if (!pair.rect) continue;
      const saved = await this.market.saveRegion({
        regionType: pair.kind,
        screenX: Math.round(pair.rect.x),
        screenY: Math.round(pair.rect.y),
        width: Math.round(pair.rect.width),
        height: Math.round(pair.rect.height),
        scaleFactor: pair.rect.scaleFactor || 1
      });
      this.tracking.applyRegion(saved);
    }
  }

  private tickClock(): void {
    const started = this.tracking.sessionStartedAt();
    if (started == null) return;
    const total = Math.max(0, Math.floor((Date.now() - started) / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    this.elapsed.set([hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':'));
  }

  private scheduleBuyClick(): void {
    this.clearBuyClick();
    const due = Date.now() + 10000;
    const tick = () => {
      if (!this.tracking.running()) {
        this.buyClickIn.set(null);
        return;
      }
      const left = Math.ceil((due - Date.now()) / 1000);
      if (left > 0) {
        this.buyClickIn.set(left);
        this.buyClick = window.setTimeout(tick, 250);
        return;
      }
      this.buyClick = null;
      this.buyClickIn.set(null);
      const buy = this.tracking.buyRegion();
      if (!buy) return;
      void window.goldm?.clickPoint(buy.x + buy.width / 2, buy.y + buy.height / 2);
    };
    tick();
  }

  private clearBuyClick(): void {
    if (this.buyClick != null) window.clearTimeout(this.buyClick);
    this.buyClick = null;
    this.buyClickIn.set(null);
  }

  private clearClock(): void {
    if (this.clock != null) window.clearInterval(this.clock);
    this.clock = null;
  }
}
