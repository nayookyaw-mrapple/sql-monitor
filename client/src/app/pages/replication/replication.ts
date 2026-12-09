import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ApiService, errorMessage } from '../../core/api.service';
import { ContextService } from '../../core/context.service';
import { ReplicationAgent, ReplicationLink, ReplicationOverview, ReplicationTrendPoint } from '../../models';
import { AutoRefresh } from '../../shared/auto-refresh';
import { AgoPipe, duration, parseDbDate } from '../../shared/format';
import { ExportData, HistoryExport } from '../sql-activity/history-export';
import { ExportInfo } from '../sql-activity/history-export-files';
import { ERRORS_EXCEL, ERRORS_PDF } from './replication-export';
import {
  AGENT_STATUS_CLASS,
  BRAND_THEME,
  HEALTH_CLASS,
  HEALTH_LABEL,
  HOUR_MS,
  LATENCY_CHART,
  LATENCY_CHART_TICKS,
  PAGE_REFRESH,
  REPLICATION_ERRORS_SHOWN,
  SECOND_MS,
} from '../../constants';

interface ChartPoint {
  x: number;
  y: number;
  point: ReplicationTrendPoint;
}

/** Round a maximum up to a tidy axis top: 1, 2, 5 or 10 times a power of ten. */
function niceCeil(v: number): number {
  if (v <= 0) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

/**
 * Transactional replication on the selected database's server: is each agent running, how far behind is
 * the subscriber, how much is waiting, and what went wrong last.
 */
@Component({
  selector: 'app-replication',
  imports: [DecimalPipe, AgoPipe, AutoRefresh, HistoryExport],
  templateUrl: './replication.html',
  styleUrl: './replication.scss',
})
export class ReplicationPage {
  protected readonly autoRefresh = PAGE_REFRESH.replication;
  private readonly api = inject(ApiService);
  protected readonly ctx = inject(ContextService);

  protected readonly data = signal<ReplicationOverview | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly updatedAt = signal<Date | null>(null);
  /** Which link the chart and the agent cards show (index into data().links). */
  protected readonly linkIndex = signal(0);
  protected readonly allErrors = signal(false);
  /** Index of the chart point under the pointer. */
  protected readonly hover = signal<number | null>(null);
  protected readonly exporting = signal<{ data: ExportData; info: ExportInfo } | null>(null);

  protected readonly healthClass = HEALTH_CLASS;
  protected readonly healthLabel = HEALTH_LABEL;
  protected readonly agentClass = AGENT_STATUS_CLASS;
  protected readonly chartBox = LATENCY_CHART;
  protected readonly fmt = duration;

  protected readonly link = computed<ReplicationLink | null>(() => this.data()?.links[this.linkIndex()] ?? this.data()?.links[0] ?? null);

  protected readonly errors = computed(() => {
    const all = this.data()?.errors ?? [];
    return this.allErrors() ? all : all.slice(0, REPLICATION_ERRORS_SHOWN);
  });
  protected readonly errorsHidden = computed(() => Math.max(0, (this.data()?.errors.length ?? 0) - REPLICATION_ERRORS_SHOWN));

  /** The latency line of the selected link: one point per period that has a measurement. */
  protected readonly chart = computed(() => {
    const d = this.data();
    const link = this.link();
    if (!d || !link) return null;
    const measured = link.trend.filter((p) => p.totalMs !== null);
    if (measured.length < 2) return null;
    const box = LATENCY_CHART;
    const end = parseDbDate(d.checkedAt)?.getTime() ?? Date.now();
    const start = end - (d.trendHours ?? 24) * HOUR_MS;
    const top = niceCeil(Math.max(...measured.map((p) => p.totalMs!)) / SECOND_MS);
    const plotW = box.width - box.left - box.right;
    const plotH = box.height - box.top - box.bottom;
    const x = (t: number) => box.left + (Math.min(Math.max(t, start), end) - start) / (end - start) * plotW;
    const y = (seconds: number) => box.top + plotH - (seconds / top) * plotH;
    const points: ChartPoint[] = measured.map((p) => ({ x: x(parseDbDate(p.at)!.getTime()), y: y(p.totalMs! / SECOND_MS), point: p }));
    const yTicks = Array.from({ length: LATENCY_CHART_TICKS + 1 }, (_, i) => {
      const v = (top / LATENCY_CHART_TICKS) * i;
      return { y: y(v), label: `${Number.isInteger(v) ? v : v.toFixed(1)} s` };
    });
    // A label every 4 hours, on the hour.
    const xTicks: { x: number; label: string }[] = [];
    const first = new Date(start);
    first.setMinutes(0, 0, 0);
    for (let t = first.getTime(); t <= end; t += HOUR_MS) {
      const h = new Date(t).getHours();
      if (t >= start && h % 4 === 0) xTicks.push({ x: x(t), label: `${String(h).padStart(2, '0')}:00` });
    }
    return {
      points,
      path: points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '),
      yTicks,
      xTicks,
      baseline: y(0),
      max: Math.max(...measured.map((p) => p.totalMs!)),
      average: measured.reduce((s, p) => s + p.totalMs!, 0) / measured.length,
    };
  });

  protected readonly hovered = computed(() => {
    const i = this.hover();
    const c = this.chart();
    return c && i !== null ? (c.points[i] ?? null) : null;
  });

  constructor() {
    // Replication belongs to the server: another database on the same server shows the same thing.
    effect(() => {
      this.ctx.key();
      if (!this.ctx.ready()) return;
      untracked(() => {
        this.data.set(null);
        this.linkIndex.set(0);
        this.load();
      });
    });
  }

  load(refresh = false): void {
    this.loading.set(true);
    this.api.replication(refresh).subscribe({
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

  /** Pointer over the chart: pick the nearest measured point. */
  onChartMove(event: MouseEvent): void {
    const c = this.chart();
    if (!c) return;
    const svg = event.currentTarget as SVGSVGElement;
    const rect = svg.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * LATENCY_CHART.width;
    let best = 0;
    for (let i = 1; i < c.points.length; i++) if (Math.abs(c.points[i].x - x) < Math.abs(c.points[best].x - x)) best = i;
    this.hover.set(best);
  }

  /** Where the tooltip sits, as a percentage of the chart's width. */
  tooltipLeft(x: number): number {
    return (x / LATENCY_CHART.width) * 100;
  }

  /** "running since ..." / "stopped at ..." / unknown, for an agent card. */
  runningText(a: ReplicationAgent): string {
    if (a.running === true) return `SQL Agent job running since ${a.runningSince?.slice(0, 16) ?? '?'}`;
    if (a.running === false) return a.stoppedAt ? `SQL Agent job stopped at ${a.stoppedAt.slice(0, 19)}` : 'SQL Agent job is not running';
    return 'Running state not readable from msdb';
  }

  seconds(n: number | null | undefined): string {
    return n === null || n === undefined ? '—' : duration(n * SECOND_MS);
  }

  /** Colour of the latency figure against the server's thresholds. */
  latencyLevel(ms: number | null): string {
    const t = this.data()?.thresholds;
    if (ms === null || !t) return '';
    return ms >= t.latencyErrorMs ? 'bad' : ms >= t.latencyWarningMs ? 'warn' : '';
  }

  backlogLevel(n: number | null): string {
    const t = this.data()?.thresholds;
    if (n === null || !t) return '';
    return n >= t.backlogError ? 'bad' : n >= t.backlogWarning ? 'warn' : '';
  }

  /** Opens the export dialog for the errors listed (all of them, not just the first few shown). */
  openExport(): void {
    const d = this.data();
    if (!d) return;
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
    this.exporting.set({
      data: {
        rows: d.errors,
        total: d.errors.length,
        excel: ERRORS_EXCEL as ExportData['excel'],
        pdf: ERRORS_PDF as ExportData['pdf'],
        pdfNote: 'The PDF is a landscape A4 list in the same colours as this page.',
      },
      info: {
        title: `Replication errors — ${d.server}`,
        details: [
          ['Server', d.server],
          ['Distribution database', d.distributionDb ?? ''],
          ['Replicating', d.links.map((l) => l.name).join(', ')],
          ['Errors in the last 24 hours', String(d.errors24h ?? 0)],
          ['Errors in the last 7 days', (d.errors7d ?? 0).toLocaleString()],
        ],
        note: `The newest ${d.errors.length} errors in the distribution database (MSrepl_errors). SQL Server writes one error as several lines; they are joined here.`,
        fileBase: `sql-monitor-replication-errors-${d.server}-${stamp}`.replace(/[^\w.-]+/g, '_'),
        sheet: 'Replication errors',
        theme: BRAND_THEME,
      },
    });
  }
}
