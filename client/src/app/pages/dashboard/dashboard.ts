import { DecimalPipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/api.service';
import { ContextService } from '../../core/context.service';
import { ActivityEvent, Summary } from '../../models';
import { AutoRefresh } from '../../shared/auto-refresh';
import { AgoPipe, CompactPipe } from '../../shared/format';
import { DASHBOARD_SCAN_RECHECK_MS, MODULE_NAMES, PAGE_REFRESH, STORAGE_KEYS } from '../../constants';

@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, DecimalPipe, AgoPipe, CompactPipe, AutoRefresh],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
})
export class Dashboard {
  protected readonly autoRefresh = PAGE_REFRESH.dashboard;
  protected readonly ctx = inject(ContextService);
  private readonly api = inject(ApiService);
  protected readonly summary = signal<Summary | null>(null);
  protected readonly events = signal<ActivityEvent[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Which end of the "last change" list to show; remembered between visits. */
  protected readonly order = signal<'newest' | 'oldest'>(this.storedOrder());
  protected readonly changedTables = computed(() => {
    const s = this.summary();
    if (!s) return [];
    return this.order() === 'oldest' ? (s.oldestChangedTables ?? []) : s.recentlyChangedTables;
  });

  constructor() {
    effect(() => {
      this.ctx.key();
      untracked(() => this.load());
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.scanTimer));
  }

  protected readonly updatedAt = signal<Date | null>(null);
  private scanTimer: ReturnType<typeof setTimeout> | undefined;

  protected setOrder(order: 'newest' | 'oldest'): void {
    this.order.set(order);
    try {
      localStorage.setItem(STORAGE_KEYS.dashboardOrder, order);
    } catch {
      /* storage unavailable */
    }
  }

  private storedOrder(): 'newest' | 'oldest' {
    try {
      return localStorage.getItem(STORAGE_KEYS.dashboardOrder) === 'oldest' ? 'oldest' : 'newest';
    } catch {
      return 'newest';
    }
  }

  protected moduleName(code: string): string {
    return MODULE_NAMES[code] ?? code.toUpperCase();
  }

  load(silent = false): void {
    if (!silent) this.loading.set(true);
    this.api.summary().subscribe({
      next: (s) => {
        this.summary.set(s);
        this.error.set(null);
        this.loading.set(false);
        this.updatedAt.set(new Date());
        // While the background scan for this site/season is filling in, poll quickly so the list appears.
        clearTimeout(this.scanTimer);
        if (s.monitor.lastChangeScanRunning) this.scanTimer = setTimeout(() => this.load(true), DASHBOARD_SCAN_RECHECK_MS);
      },
      error: (err) => {
        this.error.set(errorMessage(err));
        this.loading.set(false);
        this.updatedAt.set(new Date());
      },
    });
    this.api.activity(10).subscribe({ next: (a) => this.events.set(a.events), error: () => {} });
  }
}
