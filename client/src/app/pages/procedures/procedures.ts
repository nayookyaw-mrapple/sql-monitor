import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ApiService, errorMessage } from '../../core/api.service';
import { ContextService } from '../../core/context.service';
import { ProcUsageResult } from '../../models';
import { AutoRefresh } from '../../shared/auto-refresh';
import { AgoPipe } from '../../shared/format';
import { Pager } from '../../shared/pager';
import { ExportData, HistoryExport } from '../sql-activity/history-export';
import { ExportInfo } from '../sql-activity/history-export-files';
import { PROCS_EXCEL, PROCS_PDF } from './procedures-export';
import { BRAND_THEME, DEFAULT_PAGE_SIZE, PAGE_REFRESH, PAGE_SIZES, STORAGE_KEYS } from '../../constants';

type View = 'latest' | 'least' | 'never';

@Component({
  selector: 'app-procedures',
  imports: [DecimalPipe, AgoPipe, AutoRefresh, Pager, HistoryExport],
  templateUrl: './procedures.html',
  styleUrl: './procedures.scss',
})
export class Procedures {
  protected readonly autoRefresh = PAGE_REFRESH.procedures;
  protected readonly pageSizes = PAGE_SIZES.standard;
  private readonly api = inject(ApiService);
  protected readonly ctx = inject(ContextService);

  protected readonly data = signal<ProcUsageResult | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly updatedAt = signal<Date | null>(null);

  protected readonly search = signal('');
  protected readonly view = signal<View>(this.storedView());
  protected readonly page = signal(1);
  protected readonly pageSize = signal(DEFAULT_PAGE_SIZE);
  /** Set while the export dialog is open: the procedures and filters as they were when it was opened. */
  protected readonly exporting = signal<{ data: ExportData; info: ExportInfo } | null>(null);

  /** Procedures with a recorded use, newest first. */
  private readonly used = computed(() =>
    (this.data()?.rows ?? [])
      .filter((p) => p.lastUsed)
      .sort((a, b) => b.lastUsed!.localeCompare(a.lastUsed!) || a.procName.localeCompare(b.procName)),
  );
  protected readonly newest = computed(() => this.used()[0] ?? null);
  protected readonly oldest = computed(() => this.used().at(-1) ?? null);
  protected readonly counts = computed(() => {
    const total = this.data()?.rows.length ?? 0;
    const used = this.used().length;
    return { total, used, never: total - used, withWho: this.used().filter((p) => p.lastLogin).length };
  });

  protected readonly filtered = computed(() => {
    const view = this.view();
    const f = this.search().trim().toLowerCase();
    const rows = view === 'never' ? (this.data()?.rows ?? []).filter((p) => !p.lastUsed) : view === 'least' ? [...this.used()].reverse() : this.used();
    return f ? rows.filter((p) => [p.procName, p.lastLogin, p.lastApp, p.lastJob, p.lastHost].some((v) => v?.toLowerCase().includes(f))) : rows;
  });
  protected readonly pageRows = computed(() => {
    const start = (this.page() - 1) * this.pageSize();
    return this.filtered().slice(start, start + this.pageSize());
  });

  constructor() {
    effect(() => {
      this.ctx.key();
      if (!this.ctx.ready()) return;
      untracked(() => {
        this.data.set(null);
        this.page.set(1);
        this.load();
      });
    });
  }

  /** Opens the export dialog for the view shown (all pages), with the search applied. */
  openExport(): void {
    const d = this.data();
    if (!d) return;
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
    const views: Record<View, string> = { latest: 'Latest used', least: 'Least recently used', never: 'No use recorded' };
    const c = this.counts();
    const details: [string, string][] = [
      ['Server', d.server],
      ['Database', d.database],
      ['View', views[this.view()]],
    ];
    if (this.search().trim()) details.push(['Search', this.search().trim()]);
    details.push(['Procedures in the database', `${c.total.toLocaleString()} (${c.used.toLocaleString()} with a recorded use, ${c.never.toLocaleString()} without)`]);
    const notes = [
      "Last used is the later of SQL Server's own last-run time and the last time the activity history saw it." +
        (d.serverStart ? ` SQL Server forgets its times when it restarts (last start ${d.serverStart.slice(0, 16)}).` : ''),
    ];
    notes.push(
      d.historyOn
        ? `Used by comes from the sampled activity history, kept ${d.retentionDays} days${d.historySince ? `, recording since ${d.historySince.slice(0, 16)}` : ''}; a very short call can be missed.`
        : 'The activity history is not recording this server, so "Used by" is empty.',
    );
    if (this.view() === 'never') notes.push('"No use recorded" means not seen since recording began; it does not prove the procedure is never used.');
    this.exporting.set({
      data: {
        rows: this.filtered(),
        total: this.filtered().length,
        excel: PROCS_EXCEL as ExportData['excel'],
        pdf: PROCS_PDF as ExportData['pdf'],
        pdfNote: 'The PDF is a landscape A4 summary in the same colours as this page. Excel has the same rows with every column.',
      },
      info: {
        title: `Procedure usage — ${d.database} on ${d.server}`,
        details,
        note: notes.join(' '),
        fileBase: `sql-monitor-procedure-usage-${d.server}-${d.database}-${this.view()}-${stamp}`,
        sheet: 'Procedures',
        theme: BRAND_THEME,
      },
    });
  }

  load(): void {
    this.loading.set(true);
    this.api.sqlProcedureUsage().subscribe({
      next: (r) => {
        this.data.set(r);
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

  setView(v: View): void {
    this.view.set(v);
    this.page.set(1);
    try {
      localStorage.setItem(STORAGE_KEYS.procedureView, v);
    } catch {
      /* storage unavailable */
    }
  }

  private storedView(): View {
    try {
      const v = localStorage.getItem(STORAGE_KEYS.procedureView);
      return v === 'least' || v === 'never' ? v : 'latest';
    } catch {
      return 'latest';
    }
  }
}
