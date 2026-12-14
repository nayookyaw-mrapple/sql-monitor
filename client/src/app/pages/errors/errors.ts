import { DecimalPipe, KeyValuePipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { catchError, filter, firstValueFrom, map, of, switchMap, tap } from 'rxjs';
import { ApiService, errorMessage } from '../../core/api.service';
import { ContextService } from '../../core/context.service';
import { ErrorRow, ErrorSourceStatus, ErrorsPage, ErrorsQuery, RecurringError, Severity } from '../../models';
import { AgoPipe, CellPipe, CompactPipe } from '../../shared/format';
import { AutoRefresh } from '../../shared/auto-refresh';
import { DateRange, RangeChange, normalizeRange, resolveRange } from '../../shared/date-range';
import { Breakdown, BreakdownItem } from '../../shared/breakdown';
import { Pager } from '../../shared/pager';
import { ExportData, HistoryExport } from '../sql-activity/history-export';
import { ExportInfo } from '../sql-activity/history-export-files';
import { ERRORS_EXCEL, ERRORS_PDF, RECURRING_EXCEL, RECURRING_PDF } from './errors-export';
import {
  BRAND_THEME,
  COPIED_FEEDBACK_MS,
  DEFAULT_PAGE_SIZE,
  ERRORS_EXPORT_MAX_ROWS,
  ERRORS_EXPORT_PAGE_SIZE,
  PAGE_REFRESH,
  PAGE_SIZES,
  STORAGE_KEYS,
} from '../../constants';

@Component({
  selector: 'app-errors',
  imports: [RouterLink, DecimalPipe, KeyValuePipe, AgoPipe, CellPipe, CompactPipe, Pager, AutoRefresh, DateRange, Breakdown, HistoryExport],
  templateUrl: './errors.html',
  styleUrl: './errors.scss',
})
export class Errors {
  protected readonly autoRefresh = PAGE_REFRESH.errors;
  protected readonly pageSizes = PAGE_SIZES.standard;
  // Query params, bound by withComponentInputBinding.
  readonly source = input<string>();
  readonly tab = input<'recent' | 'recurring', string | undefined>('recent', { transform: (v) => (v === 'recurring' ? 'recurring' : 'recent') });
  readonly page = input<string>();
  readonly size = input<string>();
  readonly range = input<string>();
  readonly from = input<string>();
  readonly to = input<string>();
  readonly q = input<string>();
  readonly sev = input<string>();

  protected readonly ctx = inject(ContextService);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  protected readonly keep = () => 0;
  protected readonly rangeKey = computed(() => normalizeRange(this.range()));

  protected readonly sources = signal<ErrorSourceStatus[]>([]);
  protected readonly grantScript = signal('');
  protected readonly result = signal<ErrorsPage | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly selected = signal<ErrorRow | null>(null);
  protected readonly recurring = signal<RecurringError[]>([]);
  protected readonly recurringLoading = signal(false);
    protected readonly updatedAt = signal<Date | null>(null);
  protected readonly copied = signal(false);
  /** Set while the export dialog is open: the rows and filters as they were when it was opened. */
  protected readonly exporting = signal<{ data: ExportData; info: ExportInfo } | null>(null);
  /** True while the rows for an export are being read from the API. */
  protected readonly exportBusy = signal(false);
  private readonly reload = signal(0);
  /** Rows newer than this were not on screen the last time the page was opened. */
  private readonly lastSeen = signal<string>(this.readLastSeen());

  protected readonly fSearch = signal('');
  protected readonly fSeverity = signal('');

  protected readonly selectedSource = computed(() => this.sources().find((s) => s.id === this.source()) ?? null);
  protected readonly totals = computed(() =>
    this.sources().reduce((t, s) => ({ h24: t.h24 + s.last24h, d7: t.d7 + s.last7d }), { h24: 0, d7: 0 }),
  );
  /**
   * Which of the per-source counts the By source charts show. The sources are counted for the last 24 hours,
   * the last 7 days and all time, so the charts follow the period picker where it matches one of those.
   */
  protected readonly bySourcePeriod = computed(() => {
    const key = this.rangeKey();
    if (key === '24h') return { field: 'last24h' as const, label: 'last 24 hours', exact: true };
    if (key === 'all') return { field: 'total' as const, label: 'all time', exact: true };
    return { field: 'last7d' as const, label: 'last 7 days', exact: key === '7d' };
  });
  /** Errors per source, most first; sources with none are left out. */
  protected readonly bySource = computed<BreakdownItem[]>(() => {
    const field = this.bySourcePeriod().field;
    return this.sources()
      .filter((s) => s.available && s[field] > 0)
      .map((s) => ({ name: s.label, value: s[field], detail: `${s.category}, ${s.tableName}, last ${s.lastAt?.slice(0, 19) ?? 'never'}` }))
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  });
  protected readonly hasFilters = computed(() => !!(this.q() || this.sev()));
  /** Skipped-source warnings, except a known no-access source (shown on its card instead). */
  protected readonly skippedOther = computed(() =>
    (this.result()?.skipped ?? []).filter((s) => !this.sources().some((x) => x.id === s.source && !x.available)),
  );

  private readonly query = computed<{ q: ErrorsQuery; ctx: string; n: number } | null>(() => {
    if (this.tab() !== 'recent') return null;
    const sev = this.sev();
    // Presets are rolling windows: recomputed on every refresh (reload) so "last 7 days" stays current.
    const range = resolveRange(this.rangeKey(), this.from(), this.to());
    return {
      ctx: this.ctx.key(),
      n: this.reload(),
      q: {
        source: this.source() || undefined,
        page: Math.max(1, Number(this.page()) || 1),
        pageSize: Number(this.size()) || DEFAULT_PAGE_SIZE,
        from: range.from,
        to: range.to,
        search: this.q() || undefined,
        severity: sev === 'error' || sev === 'warning' || sev === 'info' ? (sev as Severity) : undefined,
      },
    };
  });

  constructor() {
    const destroyRef = inject(DestroyRef);

    effect(() => {
      this.ctx.key();
      untracked(() => this.loadSources());
    });

    effect(() => {
      this.fSearch.set(this.q() ?? '');
      this.fSeverity.set(this.sev() ?? '');
    });

    toObservable(this.query)
      .pipe(
        filter((q): q is NonNullable<typeof q> => q !== null),
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap((q) =>
          this.api.errors(q.q).pipe(
            map((r) => ({ ok: r as ErrorsPage | null, err: null as string | null })),
            catchError((err) => of({ ok: null, err: errorMessage(err) })),
          ),
        ),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe((r) => {
        this.loading.set(false);
        this.updatedAt.set(new Date());
        if (r.ok) {
          this.result.set(r.ok);
          this.rememberSeen(r.ok.rows);
        }
        if (r.err) this.error.set(r.err);
      });

    // Recurring tab.
    effect(() => {
      if (this.tab() !== 'recurring') return;
      const range = resolveRange(this.rangeKey(), this.from(), this.to());
      const source = this.source();
      this.ctx.key();
      this.reload();
      untracked(() => this.loadRecurring(range, source));
    });
  }

  protected sourceLabel(id: string): string {
    return this.sources().find((s) => s.id === id)?.label ?? id;
  }

  /** dbo.ma_ApplicationErrorT -> ma_ApplicationErrorT (msdb tables keep their database prefix). */
  protected shortTable(name: string): string {
    return name.startsWith('dbo.') ? name.slice(4) : name;
  }

  protected historyFor(sourceId: string): string | null {
    return this.sources().find((s) => s.id === sourceId)?.historyTable ?? null;
  }

  protected isNew(r: ErrorRow): boolean {
    return !!r.at && !!this.lastSeen() && r.at > this.lastSeen();
  }

  navigate(params: Record<string, string | number | null | undefined>): void {
    this.router.navigate([], { queryParams: params, queryParamsHandling: 'merge' });
  }

  /** Click in the By source charts: show only that source, or all of them when it is already picked. */
  toggleSourceByLabel(label: string): void {
    const s = this.sources().find((x) => x.label === label);
    if (s) this.setSource(this.source() === s.id ? null : s.id);
  }

  setSource(id: string | null): void {
    this.navigate({ source: id, page: 1 });
  }

  setTab(tab: 'recent' | 'recurring'): void {
    this.navigate({ tab: tab === 'recent' ? null : tab });
  }

  apply(): void {
    this.navigate({
      q: this.fSearch().trim() || null,
      sev: this.fSeverity() || null,
      page: 1,
    });
  }

  clear(): void {
    this.navigate({ q: null, sev: null, page: 1 });
  }

  setRange(c: RangeChange): void {
    this.navigate({ range: c.range === '7d' ? null : c.range, from: c.from, to: c.to, page: 1 });
  }

  refreshAll(): void {
    this.loadSources(true);
    this.reload.update((n) => n + 1);
  }

  /**
   * Opens the export dialog for the open tab, as filtered. Recent errors are read from the API again, every page
   * of them up to a limit, because the page itself holds only the rows on screen.
   */
  async openExport(): Promise<void> {
    if (this.exportBusy()) return;
    const recurring = this.tab() === 'recurring';
    const range = resolveRange(this.rangeKey(), this.from(), this.to());
    let rows: unknown[] = [];
    let total = 0;

    if (recurring) {
      rows = this.recurring();
      total = rows.length;
    } else {
      const q = this.query()?.q;
      if (!q) return;
      this.exportBusy.set(true);
      try {
        const all: ErrorRow[] = [];
        for (let page = 1; all.length < ERRORS_EXPORT_MAX_ROWS; page++) {
          const r = await firstValueFrom(this.api.errors({ ...q, page, pageSize: ERRORS_EXPORT_PAGE_SIZE }));
          all.push(...r.rows);
          total = r.total;
          if (page >= r.totalPages || r.rows.length === 0) break;
        }
        rows = all.slice(0, ERRORS_EXPORT_MAX_ROWS);
      } catch (err) {
        this.error.set(errorMessage(err));
        return;
      } finally {
        this.exportBusy.set(false);
      }
    }
    if (!rows.length) return;

    const now = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
    const periods: Record<string, string> = { '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days', all: 'All time' };
    const period = periods[this.rangeKey()] ?? 'Custom';
    const span = range.from || range.to ? ` (${range.from?.slice(0, 16) ?? 'start'} to ${range.to?.slice(0, 16) ?? 'now'})` : '';
    const target = this.ctx.target();
    const details: [string, string][] = [];
    if (target) details.push(['Database', `${target.database} on ${target.server}`]);
    details.push(['Period', period + span], ['Source', this.selectedSource()?.label ?? 'All sources']);
    if (!recurring && this.q()) details.push(['Search', this.q()!]);
    if (!recurring && this.sev()) details.push(['Severity', this.sev()!]);

    const notes = [recurring ? 'Identical messages grouped together (first 300 characters), most frequent first.' : 'Newest first.'];
    if (total > rows.length) notes.push(`Only the newest ${rows.length.toLocaleString()} of ${total.toLocaleString()} matching errors are included; narrow the period or the filters for the rest.`);
    for (const s of this.skippedOther()) notes.push(`${this.sourceLabel(s.source)} could not be read, so its errors are missing.`);

    this.exporting.set({
      data: {
        rows,
        total,
        excel: (recurring ? RECURRING_EXCEL : ERRORS_EXCEL) as ExportData['excel'],
        pdf: (recurring ? RECURRING_PDF : ERRORS_PDF) as ExportData['pdf'],
        pdfNote: 'The PDF is a landscape A4 list in the same colours as this page, with long messages shortened. Use Excel for the full text.',
      },
      info: {
        title: recurring ? 'Recurring errors' : 'Errors & failures',
        details,
        note: notes.join(' '),
        fileBase: `sql-monitor-${recurring ? 'recurring-errors' : 'errors'}-${stamp}`,
        sheet: recurring ? 'Recurring errors' : 'Errors',
        theme: BRAND_THEME,
      },
    });
  }

  drill(r: RecurringError): void {
    const text = (r.message ?? '').split(/\r?\n/)[0].slice(0, 80);
    this.navigate({ tab: null, source: r.source, q: text || null, page: 1 });
  }

  similar(r: ErrorRow): void {
    const text = (r.message ?? '').split(/\r?\n/)[0].slice(0, 80);
    this.selected.set(null);
    this.navigate({ source: r.source, q: text || null, page: 1 });
  }

  async copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), COPIED_FEEDBACK_MS);
    } catch {
      /* clipboard blocked */
    }
  }

  private loadSources(refresh = false): void {
    this.api.errorSources(refresh).subscribe({
      next: (r) => {
        this.sources.set(r.sources);
        this.grantScript.set(r.agentGrantScript);
      },
      error: (err) => this.error.set(errorMessage(err)),
    });
  }

  private loadRecurring(range: { from?: string; to?: string }, source: string | undefined): void {
    this.recurringLoading.set(true);
    this.api.recurringErrors(range, source || undefined).subscribe({
      next: (r) => {
        this.recurring.set(r.rows);
        this.recurringLoading.set(false);
        this.updatedAt.set(new Date());
      },
      error: (err) => {
        this.error.set(errorMessage(err));
        this.recurringLoading.set(false);
        this.updatedAt.set(new Date());
      },
    });
  }

  private readLastSeen(): string {
    try {
      return localStorage.getItem(STORAGE_KEYS.errorsLastSeen) ?? '';
    } catch {
      return '';
    }
  }

  /** Store the newest error time seen so the next visit can flag newer rows as NEW. */
  private rememberSeen(rows: ErrorRow[]): void {
    const newest = rows.reduce((m, r) => (r.at && r.at > m ? r.at : m), '');
    if (!newest) return;
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.errorsLastSeen) ?? '';
      if (newest > stored) localStorage.setItem(STORAGE_KEYS.errorsLastSeen, newest);
    } catch {
      /* storage unavailable */
    }
  }
}
