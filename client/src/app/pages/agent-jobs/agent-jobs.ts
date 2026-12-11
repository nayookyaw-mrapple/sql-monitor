import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/api.service';
import { ContextService } from '../../core/context.service';
import { AgentJob, AgentJobDetail, AgentJobs, JobStatus } from '../../models';
import { AutoRefresh } from '../../shared/auto-refresh';
import { AgoPipe, CellPipe, duration } from '../../shared/format';
import { ExportData, HistoryExport } from '../sql-activity/history-export';
import { ExportInfo } from '../sql-activity/history-export-files';
import { JOBS_EXCEL, JOBS_PDF } from './agent-jobs-export';
import { BRAND_THEME, COPIED_FEEDBACK_MS, JOB_RUNS_SHOWN, JOB_STATUS_CLASS, JOB_STATUS_LABEL, JOB_STATUS_RANK, PAGE_REFRESH } from '../../constants';

type Filter = 'all' | 'failed' | 'stepFailed' | 'running' | 'succeeded' | 'never' | 'disabled' | 'unscheduled';
type SortKey = 'status' | 'name' | 'lastRunAt' | 'lastSeconds' | 'nextRunAt' | 'failed7d';

@Component({
  selector: 'app-agent-jobs',
  imports: [DecimalPipe, RouterLink, AgoPipe, CellPipe, AutoRefresh, HistoryExport],
  templateUrl: './agent-jobs.html',
  styleUrl: './agent-jobs.scss',
})
export class AgentJobsPage {
  protected readonly autoRefresh = PAGE_REFRESH.agentJobs;
  private readonly api = inject(ApiService);
  protected readonly ctx = inject(ContextService);

  protected readonly data = signal<AgentJobs | null>(null);
  protected readonly grantScript = signal('');
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly updatedAt = signal<Date | null>(null);

  protected readonly search = signal('');
  protected readonly filter = signal<Filter>('all');
  protected readonly sortKey = signal<SortKey>('status');
  protected readonly sortDesc = signal(false);

  protected readonly selected = signal<AgentJob | null>(null);
  protected readonly detail = signal<AgentJobDetail | null>(null);
  protected readonly detailError = signal<string | null>(null);
  protected readonly allRuns = signal(false);
  protected readonly showScript = signal(false);
  protected readonly copied = signal(false);
  /** Set while the export dialog is open: the jobs and filters as they were when it was opened. */
  protected readonly exporting = signal<{ data: ExportData; info: ExportInfo } | null>(null);

  protected readonly fmt = duration;

  protected readonly counts = computed(() => {
    const jobs = this.data()?.jobs ?? [];
    return {
      enabled: jobs.filter((j) => j.enabled).length,
      disabled: jobs.filter((j) => !j.enabled).length,
      failed: jobs.filter((j) => this.matches(j, 'failed')).length,
      failed7d: jobs.filter((j) => j.failed7d > 0).length,
      running: jobs.filter((j) => j.status === 'running').length,
      succeeded: jobs.filter((j) => j.status === 'succeeded').length,
      never: jobs.filter((j) => j.status === 'never').length,
      stepFailed: jobs.filter((j) => j.stepFailures.length > 0).length,
      unscheduled: jobs.filter((j) => this.matches(j, 'unscheduled')).length,
    };
  });

  protected readonly longestRunning = computed(() => {
    const running = (this.data()?.jobs ?? []).filter((j) => j.runningSince);
    if (!running.length) return null;
    const j = running.reduce((a, b) => (a.runningSince! < b.runningSince! ? a : b));
    return `${j.name} · ${duration(this.since(j.runningSince))}`;
  });

  protected readonly rows = computed(() => {
    const f = this.search().trim().toLowerCase();
    const filter = this.filter();
    const key = this.sortKey();
    const dir = this.sortDesc() ? -1 : 1;
    return (this.data()?.jobs ?? [])
      .filter((j) => this.matches(j, filter))
      .filter(
        (j) =>
          !f ||
          [j.name, j.description, j.category, j.owner, j.failedStep, j.failedMessage, j.lastMessage, j.commandText, ...j.procs, ...j.files].some((v) => v?.toLowerCase().includes(f)),
      )
      .sort((a, b) => dir * this.compare(a, b, key) || a.name.localeCompare(b.name));
  });

  protected readonly shownRuns = computed(() => {
    const runs = this.detail()?.runs ?? [];
    return this.allRuns() ? runs : runs.slice(0, JOB_RUNS_SHOWN);
  });

  constructor() {
    effect(() => {
      this.ctx.key();
      if (!this.ctx.ready()) return;
      untracked(() => {
        this.selected.set(null);
        this.data.set(null);
        this.load();
      });
    });
  }

  /** Opens the export dialog for the jobs listed, as filtered and sorted. */
  openExport(): void {
    const d = this.data();
    if (!d) return;
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
    const filters: Record<Filter, string> = {
      all: 'All jobs',
      failed: 'Failed / cancelled',
      running: 'Running now',
      succeeded: 'Succeeded',
      never: 'Never run',
      disabled: 'Switched off (disabled)',
      stepFailed: 'A step failed in its last run',
      unscheduled: 'Enabled, but no active schedule',
    };
    const c = this.counts();
    const details: [string, string][] = [
      ['Server', d.server],
      ['Showing', filters[this.filter()]],
    ];
    if (this.search().trim()) details.push(['Search', this.search().trim()]);
    details.push(['Jobs on the server', `${d.jobs.length} (${c.failed} failed, ${c.running} running, ${c.succeeded} succeeded, ${c.never} never run, ${c.disabled} switched off)`]);
    const notes = ['Read from msdb.dbo.sysjobs and sysjobhistory. The outcome is that of the last run of each job.'];
    if (d.historySince) notes.push(`SQL Server Agent keeps a fixed number of history rows: run history goes back to ${d.historySince.slice(0, 10)}.`);
    if (!d.extras) notes.push('Running now, next run and category could not be read with this login.');
    this.exporting.set({
      data: {
        rows: this.rows(),
        total: this.rows().length,
        excel: JOBS_EXCEL as ExportData['excel'],
        pdf: JOBS_PDF as ExportData['pdf'],
        pdfNote: 'The PDF is a landscape A4 summary in the same colours as this page: fewer columns, and long messages are shortened. Use Excel for the full text.',
      },
      info: {
        title: `SQL Agent jobs — ${d.server}`,
        details,
        note: notes.join(' '),
        fileBase: `sql-monitor-agent-jobs-${d.server}-${stamp}`,
        sheet: 'Jobs',
        theme: BRAND_THEME,
      },
    });
  }

  load(refresh = false): void {
    this.loading.set(true);
    this.api.jobs(refresh).subscribe({
      next: (r) => {
        this.data.set(r.result);
        this.grantScript.set(r.grantScript);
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

  open(j: AgentJob): void {
    this.selected.set(j);
    this.detail.set(null);
    this.detailError.set(null);
    this.allRuns.set(false);
    this.api.job(j.jobId).subscribe({
      next: (d) => {
        if (this.selected() === j) this.detail.set(d);
      },
      error: (err) => {
        if (this.selected() === j) this.detailError.set(errorMessage(err));
      },
    });
  }

  sortBy(key: SortKey): void {
    if (this.sortKey() === key) {
      this.sortDesc.update((d) => !d);
    } else {
      this.sortKey.set(key);
      // Times, durations and failure counts are most useful largest first.
      this.sortDesc.set(key === 'lastRunAt' || key === 'lastSeconds' || key === 'failed7d');
    }
  }

  protected arrow(key: SortKey): string {
    return this.sortKey() === key ? (this.sortDesc() ? ' ▼' : ' ▲') : '';
  }

  /** Procedures and files not shown in the row. */
  protected more(j: AgentJob): number {
    const procs = Math.min(2, j.procs.length);
    const files = Math.min(j.procs.length ? 1 : 2, j.files.length);
    return j.procs.length + j.files.length - procs - files;
  }

  /** Why a job will not run by itself, in a few words; null when it will. */
  protected notRunning(j: AgentJob): string | null {
    if (!j.enabled) return 'Switched off';
    return j.scheduled === false ? 'No schedule' : null;
  }

  /** The schedules of a job in one line. */
  protected scheduleText(j: AgentJob): string {
    if (j.schedules === null) return 'Could not be read with this login';
    const off = j.schedulesOff ? ` · ${j.schedulesOff} more switched off` : '';
    return (j.schedules.length ? j.schedules.join(', ') : 'None active') + off;
  }

  protected statusLabel(s: JobStatus): string {
    return JOB_STATUS_LABEL[s] ?? s;
  }

  protected statusClass(s: JobStatus): string {
    return JOB_STATUS_CLASS[s] ?? 'sev-off';
  }

  /** Milliseconds since a database time. The database clock is taken to match this computer's. */
  protected since(at: string | null): number {
    return at ? Math.max(0, Date.now() - new Date(at.replace(' ', 'T')).getTime()) : 0;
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

  private matches(j: AgentJob, filter: Filter): boolean {
    switch (filter) {
      case 'failed':
        return j.status === 'failed' || j.status === 'cancelled' || j.status === 'retry';
      case 'disabled':
        return !j.enabled;
      case 'stepFailed':
        return j.stepFailures.length > 0;
      case 'unscheduled':
        return j.enabled && j.scheduled === false;
      case 'all':
        return true;
      default:
        return j.status === filter;
    }
  }

  private compare(a: AgentJob, b: AgentJob, key: SortKey): number {
    switch (key) {
      case 'name':
        return 0;
      case 'status':
        return JOB_STATUS_RANK[a.status] - JOB_STATUS_RANK[b.status] || Number(b.enabled) - Number(a.enabled);
      case 'lastSeconds':
        return (a.lastSeconds ?? -1) - (b.lastSeconds ?? -1);
      case 'failed7d':
        return a.failed7d - b.failed7d || a.runs7d - b.runs7d;
      default:
        return (a[key] ?? '').localeCompare(b[key] ?? '');
    }
  }
}
