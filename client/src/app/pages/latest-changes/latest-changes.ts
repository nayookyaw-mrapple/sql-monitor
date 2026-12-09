import { KeyValuePipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { ApiService, errorMessage } from '../../core/api.service';
import { ContextService } from '../../core/context.service';
import { LatestChangeRow, MonitorStatus } from '../../models';
import { AgoPipe, CellPipe, actionClass } from '../../shared/format';
import { AutoRefresh } from '../../shared/auto-refresh';
import { DateRange, RangeChange, normalizeRange, resolveRange } from '../../shared/date-range';
import { Pager } from '../../shared/pager';
import { DEFAULT_PAGE_SIZE, LATEST_CHANGES_PER_TABLE, MODULE_NAMES, PAGE_REFRESH, PAGE_SIZES } from '../../constants';

@Component({
  selector: 'app-latest-changes',
  imports: [RouterLink, KeyValuePipe, AgoPipe, CellPipe, Pager, AutoRefresh, DateRange],
  templateUrl: './latest-changes.html',
  styleUrl: './latest-changes.scss',
})
export class LatestChanges {
  protected readonly autoRefresh = PAGE_REFRESH.latestChanges;
  protected readonly pageSizes = PAGE_SIZES.short;
  // Query params (bound by withComponentInputBinding): ?range=24h|7d|30d|all|custom&from=&to=
  readonly range = input<string>();
  readonly from = input<string>();
  readonly to = input<string>();
  protected readonly rangeKey = computed(() => normalizeRange(this.range()));
  protected readonly scanned = signal<number | null>(null);
  private readonly router = inject(Router);
  private sub?: Subscription;

  protected readonly ctx = inject(ContextService);
  private readonly api = inject(ApiService);
  protected readonly moduleNames = MODULE_NAMES;
  protected readonly modules = Object.keys(MODULE_NAMES);
  protected readonly actionClass = actionClass;
  protected readonly keep = () => 0;

  protected readonly rows = signal<LatestChangeRow[]>([]);
  protected readonly monitor = signal<MonitorStatus | null>(null);
  protected readonly module = signal('');
  protected readonly updatedAt = signal<Date | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(DEFAULT_PAGE_SIZE);
  protected readonly perTable = signal(LATEST_CHANGES_PER_TABLE);

  // Filters. Action, user and table are applied by the server (so matches are not cut off by the
  // per-table row cap); the search box filters the rows already loaded.
  protected readonly action = signal('');
  protected readonly user = signal('');
  protected readonly table = signal('');
  protected readonly search = signal('');
  protected readonly actionOptions = signal<string[]>([]);
  protected readonly userOptions = signal<string[]>([]);
  protected readonly tableOptions = signal<string[]>([]);
  private optionsFor = '';
  protected readonly filtered = computed(() => !!(this.action() || this.user() || this.table() || this.search().trim()));

  protected readonly shown = computed(() => {
    const words = this.search().trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return this.rows();
    return this.rows().filter((r) => {
      const text = [r.table, r.module, r.action, r.user, ...Object.entries(r.summary).flat()].join(' ').toLowerCase();
      return words.every((w) => text.includes(w));
    });
  });
  protected readonly pageRows = computed(() => {
    const start = (this.page() - 1) * this.pageSize();
    return this.shown().slice(start, start + this.pageSize());
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.sub?.unsubscribe();
    });
    effect(() => {
      this.ctx.key();
      this.module();
      this.action();
      this.user();
      this.table();
      this.rangeKey();
      this.from();
      this.to();
      untracked(() => {
        this.page.set(1);
        this.load();
      });
    });
  }

  setRange(c: RangeChange): void {
    this.router.navigate([], {
      queryParams: { range: c.range === 'custom' || c.range !== '7d' ? c.range : null, from: c.from, to: c.to },
      queryParamsHandling: 'merge',
    });
  }

  setModule(m: string): void {
    this.module.set(m);
  }

  /** Applies a typed filter shortly after the last keystroke, so each letter is not a server query. */
  clearFilters(): void {
    this.action.set('');
    this.user.set('');
    this.table.set('');
    this.search.set('');
    this.page.set(1);
  }

  /** Dropdown choices: every action, user and table seen in this database / module / period so far. */
  private addOptions(rows: LatestChangeRow[]): void {
    const scope = [this.ctx.key(), this.module(), this.rangeKey(), this.from(), this.to()].join('|');
    const fresh = scope !== this.optionsFor;
    this.optionsFor = scope;
    const merge = (old: string[], values: (string | null)[]) =>
      [...new Set([...(fresh ? [] : old), ...values.filter((v): v is string => !!v)])].sort((a, b) => a.localeCompare(b));
    this.actionOptions.update((o) => merge(o, rows.map((r) => r.action)));
    this.userOptions.update((o) => merge(o, rows.map((r) => r.user)));
    this.tableOptions.update((o) => merge(o, rows.map((r) => r.table.replace('dbo.', ''))));
  }

  load(): void {
    this.loading.set(true);
    this.sub?.unsubscribe();
    const range = resolveRange(this.rangeKey(), this.from(), this.to());
    const filter = { action: this.action() || undefined, user: this.user() || undefined, table: this.table() || undefined };
    this.sub = this.api.latestChanges(1000, this.module() || undefined, range, filter).subscribe({
      next: (r) => {
        this.rows.set(r.rows);
        this.perTable.set(r.perTable ?? 25);
        this.addOptions(r.rows);
        this.scanned.set(r.scannedTables);
        this.monitor.set(r.monitor);
        this.error.set(null);
        this.loading.set(false);
        this.updatedAt.set(new Date());
      },
      error: (err) => {
        this.error.set(errorMessage(err));
        this.loading.set(false);
        this.updatedAt.set(new Date());
      },
    });
  }
}
