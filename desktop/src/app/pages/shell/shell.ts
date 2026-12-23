import { Component, effect, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { AppBuys } from '../../core/app-buys';
import { DeskLock } from '../../core/desk-lock';
import { RunningStrikes } from '../../core/running-strikes';
import { errorMessage } from '../../core/api';
import { AppUpdate } from '../../core/app-update';
import { AngelService } from '../../core/angel.service';
import { KotakService } from '../../core/kotak.service';
import { allowsAngel, allowsKotak } from '../../core/platforms';
import { TrackingService } from '../../core/tracking.service';
import { TradeSettings } from '../../core/trade-settings';
import { AiSuggestService } from '../../core/ai-suggest.service';


@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './shell.html'
})
export class ShellPage implements OnInit, OnDestroy {
  readonly auth = inject(AuthService);
  readonly updates = inject(AppUpdate);
  readonly desk = inject(DeskLock);
  private readonly running = inject(RunningStrikes);
  private readonly buys = inject(AppBuys);
  private readonly router = inject(Router);
  readonly tracking = inject(TrackingService);
  readonly trade = inject(TradeSettings);
  readonly ai = inject(AiSuggestService);
  readonly loadError = signal<string | null>(null);
  readonly captureActive = signal(this.router.url.startsWith('/capture'));
  readonly angelActive = signal(this.hidesSettings(this.router.url));
  readonly marketActive = signal(this.isMarket(this.router.url));
  readonly reportActive = signal(this.isReport(this.router.url));
  readonly angelMenu = signal(this.router.url.startsWith('/angel'));
  readonly kotakMenu = signal(this.router.url.startsWith('/kotak'));
  readonly angel = inject(AngelService);
  readonly kotak = inject(KotakService);
  readonly positionsOpen = signal(false);
  readonly fullWidth = signal(true);
  readonly angelCode = signal('');
  readonly angelKey = signal('');
  readonly angelPin = signal('');
  readonly angelTotp = signal('');
  readonly angelConnecting = signal(false);
  readonly angelNote = signal('');
  readonly angelError = signal<string | null>(null);
  readonly kotakMobile = signal('');
  readonly kotakUcc = signal('');
  readonly kotakToken = signal('');
  readonly kotakMpin = signal('');
  readonly kotakTotp = signal('');
  readonly kotakConnecting = signal(false);
  readonly kotakNote = signal('');
  readonly kotakError = signal<string | null>(null);
  readonly accountName = signal('');
  readonly accountEmail = signal('');
  readonly accountPhone = signal('');
  readonly accountPin = signal('');
  readonly accountPinAgain = signal('');
  readonly accountNote = signal('');
  readonly accountError = signal<string | null>(null);
  readonly tradeNote = signal('');
  readonly tradeError = signal<string | null>(null);
  readonly tradeSaving = signal(false);
  readonly settingsTab = signal<'angel' | 'kotak' | 'account' | 'trade'>('angel');
  private seenUser: number | null | undefined = undefined;
  private lotTimer: number | null = null;

  constructor() {
    effect(() => {
      const id = this.auth.user()?.userId ?? null;
      if (id === this.seenUser) return;
      this.seenUser = id;
      this.pullAngel();
      this.pullKotak();
      this.pullAccount();
      this.angelNote.set('');
      this.angelError.set(null);
      this.kotakNote.set('');
      this.kotakError.set(null);
      this.accountNote.set('');
      this.accountError.set(null);
      this.positionsOpen.set(false);
      this.syncHolding(false);
    });
    effect(() => {
      window.goldm?.setStrikeBusy(this.desk.live());
    });
    effect(() => {
      this.angelCode.set(this.angel.clientCode());
      this.angelKey.set(this.angel.apiKey());
      this.angelPin.set(this.angel.brokerPin());
    });
    effect(() => {
      this.kotakMobile.set(this.kotak.mobile());
      this.kotakUcc.set(this.kotak.ucc());
      this.kotakToken.set(this.kotak.accessToken());
      this.kotakMpin.set(this.kotak.mpin());
    });
  }

  ngOnDestroy(): void {
    if (this.lotTimer != null) window.clearInterval(this.lotTimer);
    this.ai.stop();
  }

  ngOnInit(): void {
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe(() => {
      const onCapture = this.router.url.startsWith('/capture');
      this.angelActive.set(this.hidesSettings(this.router.url));
      this.marketActive.set(this.isMarket(this.router.url));
      this.reportActive.set(this.isReport(this.router.url));
      this.angelMenu.set(this.router.url.startsWith('/angel'));
      this.kotakMenu.set(this.router.url.startsWith('/kotak'));
      if (this.captureActive() && !onCapture) {
        void this.restoreApp();
        return;
      }
      this.captureActive.set(onCapture);
    });
    if (window.goldm?.isDesktop) {
      void window.goldm.setWindowMode?.('desk');
      void window.goldm.setAlwaysOnTop(true);
    }
    void this.updates.check();
    void this.tracking.loadRegions().catch((error) => {
      this.loadError.set(errorMessage(error, 'Saved screen areas could not be loaded.'));
    });
    void this.auth.refresh().then(() => {
      this.pullAccount();
      this.alignSettingsTab();
    }).catch(() => this.pullAccount());
    this.pullAngel();
    this.syncHolding(false);
    void this.syncLots();
    this.lotTimer = window.setInterval(() => void this.syncLots(), 5000);
    this.ai.start();
  }

  isAdmin(): boolean {
    return this.auth.user()?.role === 'Admin';
  }

  allowsAngel(): boolean {
    return allowsAngel(this.auth.user());
  }

  allowsKotak(): boolean {
    return allowsKotak(this.auth.user());
  }

  private alignSettingsTab(): void {
    const tab = this.settingsTab();
    if (tab === 'angel' && !this.allowsAngel()) this.settingsTab.set(this.allowsKotak() ? 'kotak' : 'account');
    if (tab === 'kotak' && !this.allowsKotak()) this.settingsTab.set(this.allowsAngel() ? 'angel' : 'account');
  }

  showPositions(): boolean {
    return false;
  }

  togglePositions(): void {
    this.positionsOpen.set(false);
  }

  private hidesSettings(url: string): boolean {
    return this.isMarket(url) || url.includes('/positions');
  }

  private isMarket(url: string): boolean {
    return url.startsWith('/angel/market') || url.startsWith('/kotak/market') || url.startsWith('/angel?') || url === '/angel';
  }

  private isReport(url: string): boolean {
    return url.startsWith('/angel/report') || url.startsWith('/kotak/report') || url.startsWith('/logs');
  }

  async connectAngel(): Promise<void> {
    this.angelError.set(null);
    this.angelNote.set('');
    this.angelConnecting.set(true);
    try {
      await this.angel.connect(this.angelCode(), this.angelKey(), this.angelPin(), this.angelTotp());
      this.angelTotp.set('');
    } catch (error) {
      this.angelError.set(error instanceof Error ? error.message : 'Angel One login failed.');
    } finally {
      this.angelConnecting.set(false);
    }
  }

  disconnectAngel(): void {
    this.angel.disconnect();
    this.angelTotp.set('');
    this.angelError.set(null);
    this.angelNote.set('');
  }

  async saveAngel(): Promise<void> {
    this.angelError.set(null);
    this.angelNote.set('');
    try {
      await this.angel.saveDetails(this.angelCode(), this.angelKey(), this.angelPin());
      this.angelNote.set('Angel One details saved for this account.');
    } catch (error) {
      this.angelError.set(errorMessage(error, 'Angel One details could not be saved.'));
    }
  }

  async connectKotak(): Promise<void> {
    this.kotakError.set(null);
    this.kotakNote.set('');
    this.kotakConnecting.set(true);
    try {
      await this.kotak.connect(this.kotakMobile(), this.kotakUcc(), this.kotakToken(), this.kotakMpin(), this.kotakTotp());
      this.kotakTotp.set('');
    } catch (error) {
      this.kotakError.set(error instanceof Error ? error.message : 'Kotak Neo login failed.');
    } finally {
      this.kotakConnecting.set(false);
    }
  }

  disconnectKotak(): void {
    this.kotak.disconnect();
    this.kotakTotp.set('');
    this.kotakError.set(null);
    this.kotakNote.set('');
  }

  async saveKotak(): Promise<void> {
    this.kotakError.set(null);
    this.kotakNote.set('');
    try {
      await this.kotak.saveDetails(this.kotakMobile(), this.kotakUcc(), this.kotakToken(), this.kotakMpin());
      this.kotakNote.set('Kotak Neo details saved for this account.');
    } catch (error) {
      this.kotakError.set(errorMessage(error, 'Kotak Neo details could not be saved.'));
    }
  }

  async saveTrade(): Promise<void> {
    this.tradeError.set(null);
    this.tradeNote.set('');
    this.tradeSaving.set(true);
    try {
      await this.trade.saveForUser();
      this.tradeNote.set('Trade settings saved for this account.');
    } catch (error) {
      this.tradeError.set(errorMessage(error, 'Trade settings could not be saved.'));
    } finally {
      this.tradeSaving.set(false);
    }
  }

  async saveAccount(): Promise<void> {
    this.accountError.set(null);
    this.accountNote.set('');
    const pin = this.accountPin().trim();
    if (pin || this.accountPinAgain().trim()) {
      if (pin.length !== 4 || pin !== this.accountPinAgain().trim()) {
        this.accountError.set('Enter the same 4-digit MPIN in both boxes.');
        return;
      }
    }
    try {
      await this.auth.saveProfile({
        displayName: this.accountName(),
        email: this.accountEmail(),
        phone: this.accountPhone(),
        pin
      });
      this.accountPin.set('');
      this.accountPinAgain.set('');
      this.accountNote.set('Account saved.');
      this.pullAccount();
    } catch (error) {
      this.accountError.set(errorMessage(error, 'The account could not be saved.'));
    }
  }

  private pullAngel(): void {
    this.angelCode.set(this.angel.clientCode());
    this.angelKey.set(this.angel.apiKey());
    this.angelPin.set(this.angel.brokerPin());
  }

  private pullKotak(): void {
    this.kotakMobile.set(this.kotak.mobile());
    this.kotakUcc.set(this.kotak.ucc());
    this.kotakToken.set(this.kotak.accessToken());
    this.kotakMpin.set(this.kotak.mpin());
  }

  textFrom(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  private pullAccount(): void {
    const user = this.auth.user();
    this.accountName.set(user?.displayName ?? '');
    this.accountEmail.set(user?.email ?? '');
    this.accountPhone.set(user?.phone ?? '');
  }

  setLotSize(event: Event): void {
    this.trade.setLotSize(numberFrom(event));
  }

  setProfit(event: Event): void {
    this.trade.setProfitPercent(numberFrom(event));
  }

  setLoss(event: Event): void {
    this.trade.setLossPercent(numberFrom(event));
  }

  setMinutes(event: Event): void {
    this.trade.setMinutes(numberFrom(event));
  }

  setLotSize2(event: Event): void {
    this.trade.setLotSize2(numberFrom(event));
  }

  setProfit2(event: Event): void {
    this.trade.setProfit2Percent(numberFrom(event));
  }

  setLoss2(event: Event): void {
    this.trade.setLoss2Percent(numberFrom(event));
  }

  setMinutes2(event: Event): void {
    this.trade.setMinutes2(numberFrom(event));
  }

  setLotSize3(event: Event): void {
    this.trade.setLotSize3(numberFrom(event));
  }

  setProfit3(event: Event): void {
    this.trade.setProfit3Percent(numberFrom(event));
  }

  setLoss3(event: Event): void {
    this.trade.setLoss3Percent(numberFrom(event));
  }

  setMinutes3(event: Event): void {
    this.trade.setMinutes3(numberFrom(event));
  }

  setSellFirst(event: Event): void {
    this.trade.setSellFirst(numberFrom(event));
  }

  setSellLater(event: Event): void {
    this.trade.setSellLater(numberFrom(event));
  }

  setSellAfterLoss(event: Event): void {
    this.trade.setSellAfterLoss(numberFrom(event));
  }

  openCapture(event: Event): void {
    event.preventDefault();
    if (this.captureActive()) return;
    void this.openCaptureBar();
  }

  private async openCaptureBar(): Promise<void> {
    if (window.goldm?.isDesktop) await window.goldm.enterCapture();
    this.captureActive.set(true);
    await this.router.navigate(['/capture']);
    await window.goldm?.revealWindow();
  }

  private async restoreApp(): Promise<void> {
    if (window.goldm?.isDesktop) await window.goldm.exitCapture();
    this.captureActive.set(false);
    await window.goldm?.revealWindow();
  }

  minimize(): void {
    window.goldm?.minimizeWindow();
  }

  keepTrading(event: Event): void {
    if (!this.desk.holding()) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('.nav-positions, .nav-market')) return;
    event.preventDefault();
    event.stopPropagation();
  }

  private syncHolding(flatKnown: boolean): void {
    this.desk.holding.set(!flatKnown && this.buys.hasQty());
  }

  private async syncLots(): Promise<void> {
    if (!this.buys.hasQty()) {
      this.desk.holding.set(false);
      return;
    }
    if (!this.angel.connected()) {
      this.desk.holding.set(true);
      return;
    }
    try {
      const rows = await this.angel.positions();
      const open = new Set(rows.filter((row) => row.netQty > 0).map((row) => row.token));
      this.buys.retainOpen(open);
      this.desk.holding.set(this.buys.hasQty());
    } catch {
      this.desk.holding.set(this.buys.hasQty());
    }
  }

  zoom(event?: Event): void {
    if (this.desk.holding()) return;
    const target = event?.target as HTMLElement | undefined;
    if (target?.closest('button, a, input, label, select')) return;
    window.goldm?.endDrag();
    void window.goldm?.zoomWindow().then((filled) => this.fullWidth.set(!!filled));
  }

  titleDown(event: PointerEvent): void {
    if (event.button !== 0 || event.detail > 1) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, a, input, label, select')) return;
    const header = event.currentTarget as HTMLElement;
    header.setPointerCapture(event.pointerId);
    const startX = event.screenX;
    const startY = event.screenY;
    const move = (ev: PointerEvent) => {
      window.goldm?.dragWindow(ev.screenX - startX, ev.screenY - startY);
    };
    header.addEventListener('pointermove', move);
    const stop = () => {
      header.removeEventListener('pointermove', move);
      header.removeEventListener('pointerup', stop);
      window.goldm?.endDrag();
    };
    header.addEventListener('pointerup', stop);
  }

  titleUp(): void {
    window.goldm?.endDrag();
  }

  closeApp(): void {
    this.running.detach();
    if (this.desk.holding()) return;
    window.goldm?.closeWindow();
  }

  signOut(): void {
    if (this.desk.holding()) return;
    this.running.detach();
    this.tracking.stop();
    this.angel.disconnect();
    void window.goldm?.closePrivateWindows?.();
    this.auth.signOut();
    void this.router.navigate(['/login']);
  }
}

function numberFrom(event: Event): number {
  return Number((event.target as HTMLInputElement).value);
}
