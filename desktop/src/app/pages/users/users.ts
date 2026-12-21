import { Component, ElementRef, computed, inject, OnInit, signal, ViewChild } from '@angular/core';
import { Router } from '@angular/router';
import { errorMessage } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { UserProfile } from '../../core/models';
import { liveTradeLabel, platformLabel } from '../../core/platforms';

@Component({
  selector: 'app-users',
  templateUrl: './users.html'
})
export class UsersPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  @ViewChild('accountForm') private accountForm?: ElementRef<HTMLElement>;
  readonly rows = signal<UserProfile[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly note = signal('');
  readonly name = signal('');
  readonly userName = signal('');
  readonly email = signal('');
  readonly phone = signal('');
  readonly pin = signal('');
  readonly role = signal('User');
  readonly expiresOn = signal('');
  readonly allowMany = signal(false);
  readonly liveAngel = signal(false);
  readonly liveKotak = signal(false);
  readonly allowAngel = signal(true);
  readonly allowKotak = signal(true);
  readonly platformFilter = signal<'all' | 'angel' | 'kotak'>('all');
  readonly clearMachine = signal(false);
  readonly machineId = signal('');
  readonly editing = signal<UserProfile | null>(null);
  readonly busyId = signal<number | null>(null);
  readonly query = signal('');
  readonly page = signal(1);
  readonly pageSize = 5;
  readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const platform = this.platformFilter();
    const rows = this.rows().filter((row) => {
      if (platform === 'angel') return row.allowAngel !== false;
      if (platform === 'kotak') return row.allowKotak !== false;
      return true;
    });
    if (!q) return rows;
    return rows.filter((row) =>
      [row.displayName, row.userName, row.email, row.phone, row.role, platformLabel(row)]
        .some((value) => (value ?? '').toLowerCase().includes(q))
    );
  });
  readonly pageCount = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize)));
  readonly safePage = computed(() => Math.min(this.page(), this.pageCount()));
  readonly pageRows = computed(() => {
    const start = (this.safePage() - 1) * this.pageSize;
    return this.filtered().slice(start, start + this.pageSize);
  });
  readonly rangeStart = computed(() => this.filtered().length === 0 ? 0 : (this.safePage() - 1) * this.pageSize + 1);
  readonly rangeEnd = computed(() => Math.min(this.safePage() * this.pageSize, this.filtered().length));
  readonly pages = computed(() => Array.from({ length: this.pageCount() }, (_, index) => index + 1));

  ngOnInit(): void {
    if (this.auth.user()?.role !== 'Admin') {
      void this.router.navigate(['/dashboard']);
      return;
    }
    void this.reload();
  }

  async reload(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.rows.set(await this.auth.users());
    } catch (error) {
      this.error.set(errorMessage(error, 'Users could not be loaded.'));
    } finally {
      this.loading.set(false);
    }
  }

  edit(row: UserProfile): void {
    this.error.set(null);
    this.note.set('');
    this.editing.set(row);
    this.name.set(row.displayName);
    this.userName.set(row.userName);
    this.email.set(row.email ?? '');
    this.phone.set(row.phone ?? '');
    this.pin.set('');
    this.role.set(row.role === 'Admin' ? 'Admin' : 'User');
    this.expiresOn.set(row.expiresOn ?? '');
    this.allowMany.set(row.allowMultipleDevices);
    this.allowAngel.set(row.allowAngel !== false);
    this.allowKotak.set(row.allowKotak !== false);
    this.liveAngel.set(row.allowAngel !== false && (row.liveAngel === true || (row.liveAngel == null && row.liveTrading)));
    this.liveKotak.set(row.allowKotak !== false && (row.liveKotak === true || (row.liveKotak == null && row.liveTrading)));
    this.clearMachine.set(false);
    this.machineId.set(row.boundMachineId ?? '');
    queueMicrotask(() => this.accountForm?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  cancelEdit(): void {
    this.editing.set(null);
    this.clearForm();
  }

  isSelf(row: UserProfile): boolean {
    return row.userId === this.auth.user()?.userId;
  }

  async submit(): Promise<void> {
    const row = this.editing();
    if (row) await this.save(row);
    else await this.create();
  }

  async setActive(row: UserProfile, active: boolean): Promise<void> {
    if (!active && this.isSelf(row)) {
      this.error.set('You cannot turn off your own account.');
      return;
    }
    this.error.set(null);
    this.note.set('');
    this.busyId.set(row.userId);
    try {
      await this.auth.updateUser(row.userId, this.payload(row, active));
      this.note.set(active ? `${row.displayName} is active.` : `${row.displayName} is inactive.`);
      if (this.editing()?.userId === row.userId) this.editing.set({ ...row, isActive: active });
      await this.reload();
    } catch (error) {
      this.error.set(errorMessage(error, 'The account status could not be changed.'));
    } finally {
      this.busyId.set(null);
    }
  }

  search(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
    this.page.set(1);
  }

  setPlatformFilter(platform: 'all' | 'angel' | 'kotak'): void {
    this.platformFilter.set(platform);
    this.page.set(1);
  }

  setAllowAngel(allowed: boolean): void {
    this.allowAngel.set(allowed);
    if (!allowed) this.liveAngel.set(false);
  }

  setAllowKotak(allowed: boolean): void {
    this.allowKotak.set(allowed);
    if (!allowed) this.liveKotak.set(false);
  }

  platformLabel(row: UserProfile): string {
    return platformLabel(row);
  }

  liveTradeLabel(row: UserProfile): string {
    return liveTradeLabel(row);
  }

  go(page: number): void {
    this.page.set(Math.min(Math.max(1, page), this.pageCount()));
  }

  expiryLabel(value: string | null): string {
    if (!value) return '—';
    const [year, month, day] = value.split('-').map(Number);
    if (!year || !month || !day) return value;
    return new Date(year, month - 1, day).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  isExpired(value: string | null): boolean {
    if (!value) return false;
    const today = new Date();
    const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    return value < stamp;
  }

  text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  private async create(): Promise<void> {
    this.error.set(null);
    this.note.set('');
    if (!this.allowAngel() && !this.allowKotak()) {
      this.error.set('Choose at least one platform.');
      return;
    }
    try {
      await this.auth.createUser({
        displayName: this.name(),
        userName: this.userName(),
        email: this.email(),
        phone: this.phone(),
        pin: this.pin(),
        allowMultipleDevices: this.role() === 'Admin' || this.allowMany(),
        liveTrading: this.liveAngel() || this.liveKotak(),
        liveAngel: this.allowAngel() && this.liveAngel(),
        liveKotak: this.allowKotak() && this.liveKotak(),
        allowAngel: this.allowAngel(),
        allowKotak: this.allowKotak(),
        role: this.role(),
        expiresOn: this.expiresOn()
      });
      this.clearForm();
      this.note.set('User created.');
      await this.reload();
    } catch (error) {
      this.error.set(errorMessage(error, 'The user could not be created.'));
    }
  }

  private async save(row: UserProfile): Promise<void> {
    this.error.set(null);
    this.note.set('');
    if (!this.allowAngel() && !this.allowKotak()) {
      this.error.set('Choose at least one platform.');
      return;
    }
    this.busyId.set(row.userId);
    try {
      await this.auth.updateUser(row.userId, {
        displayName: this.name(),
        email: this.email(),
        phone: this.phone(),
        pin: this.pin(),
        allowMultipleDevices: this.role() === 'Admin' || this.allowMany(),
        liveTrading: this.liveAngel() || this.liveKotak(),
        liveAngel: this.allowAngel() && this.liveAngel(),
        liveKotak: this.allowKotak() && this.liveKotak(),
        allowAngel: this.allowAngel(),
        allowKotak: this.allowKotak(),
        isActive: row.isActive,
        clearMachine: false,
        role: this.isSelf(row) ? row.role : this.role(),
        expiresOn: this.expiresOn(),
        machineId: this.machineId()
      });
      this.note.set(`${this.name() || row.displayName} saved.`);
      if (this.isSelf(row)) await this.auth.refresh();
      this.cancelEdit();
      await this.reload();
    } catch (error) {
      this.error.set(errorMessage(error, 'The user could not be saved.'));
    } finally {
      this.busyId.set(null);
    }
  }

  private payload(row: UserProfile, active: boolean) {
    return {
      displayName: row.displayName,
      email: row.email ?? '',
      phone: row.phone ?? '',
      pin: '',
      allowMultipleDevices: row.allowMultipleDevices,
      liveTrading: row.liveAngel === true || row.liveKotak === true || row.liveTrading,
      liveAngel: row.allowAngel !== false && (row.liveAngel === true || (row.liveAngel == null && row.liveTrading)),
      liveKotak: row.allowKotak !== false && (row.liveKotak === true || (row.liveKotak == null && row.liveTrading)),
      allowAngel: row.allowAngel !== false,
      allowKotak: row.allowKotak !== false,
      isActive: active,
      clearMachine: false,
      role: row.role,
      expiresOn: row.expiresOn ?? '',
      machineId: row.boundMachineId ?? ''
    };
  }

  private clearForm(): void {
    this.name.set('');
    this.userName.set('');
    this.email.set('');
    this.phone.set('');
    this.pin.set('');
    this.role.set('User');
    this.expiresOn.set('');
    this.allowMany.set(false);
    this.liveAngel.set(false);
    this.liveKotak.set(false);
    this.allowAngel.set(true);
    this.allowKotak.set(true);
    this.clearMachine.set(false);
    this.machineId.set('');
  }
}
