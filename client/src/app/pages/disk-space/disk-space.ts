import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ApiService, errorMessage } from '../../core/api.service';
import { ContextService } from '../../core/context.service';
import { StorageDatabase, StorageFile, StorageOverview, StorageVolume } from '../../models';
import { AutoRefresh } from '../../shared/auto-refresh';
import { AgoPipe } from '../../shared/format';
import { ExportData, HistoryExport } from '../sql-activity/history-export';
import { ExportInfo } from '../sql-activity/history-export-files';
import { DATABASES_EXCEL, DATABASES_PDF, FILES_EXCEL, FILES_PDF, GROWTH_EXCEL, GROWTH_PDF, fileSize } from './disk-space-export';
import { BRAND_THEME, DiskSpaceTab, HEALTH_CLASS, HEALTH_LABEL, PAGE_REFRESH, SIZE_SPARKLINE, SPARKLINE_MIN_RANGE_SHARE } from '../../constants';

/**
 * Disk and file space of the selected database's server: volumes, databases, files, TempDB and growth.
 */
@Component({
  selector: 'app-disk-space',
  imports: [DecimalPipe, AgoPipe, AutoRefresh, HistoryExport],
  templateUrl: './disk-space.html',
  styleUrl: './disk-space.scss',
})
export class DiskSpacePage {
  protected readonly autoRefresh = PAGE_REFRESH.diskSpace;
  private readonly api = inject(ApiService);
  protected readonly ctx = inject(ContextService);

  protected readonly data = signal<StorageOverview | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly updatedAt = signal<Date | null>(null);
  protected readonly tab = signal<DiskSpaceTab>('databases');
  protected readonly search = signal('');
  protected readonly exporting = signal<{ data: ExportData; info: ExportInfo } | null>(null);

  protected readonly healthClass = HEALTH_CLASS;
  protected readonly healthLabel = HEALTH_LABEL;
  protected readonly spark = SIZE_SPARKLINE;
  protected readonly size = fileSize;

  protected readonly databases = computed(() => {
    const f = this.search().trim().toLowerCase();
    return (this.data()?.databases ?? []).filter((d) => !f || d.name.toLowerCase().includes(f));
  });

  protected readonly files = computed<StorageFile[]>(() => {
    const f = this.search().trim().toLowerCase();
    return (this.data()?.databases ?? [])
      .flatMap((d) => d.files)
      .filter((x) => !f || [x.db, x.name, x.path].some((v) => v.toLowerCase().includes(f)))
      .sort((a, b) => b.sizeMb - a.sizeMb);
  });

  protected readonly growth = computed(() => {
    const f = this.search().trim().toLowerCase();
    return (this.data()?.growthEvents ?? []).filter((e) => !f || [e.db, e.file, e.app, e.login].some((v) => v?.toLowerCase().includes(f)));
  });

  protected readonly totals = computed(() => {
    const dbs = this.data()?.databases ?? [];
    return {
      dataMb: dbs.reduce((s, d) => s + d.dataMb, 0),
      logMb: dbs.reduce((s, d) => s + d.logMb, 0),
      count: dbs.length,
    };
  });

  /** The volume with the least room: by days until full when there is a forecast, else by free percent. */
  protected readonly tightest = computed<StorageVolume | null>(() => {
    const v = this.data()?.volumes ?? [];
    if (v.length === 0) return null;
    const forecast = v.filter((x) => x.daysUntilFull !== null).sort((a, b) => a.daysUntilFull! - b.daysUntilFull!)[0];
    return forecast ?? [...v].sort((a, b) => a.freePercent - b.freePercent)[0];
  });

  protected readonly exportCount = computed(() =>
    this.tab() === 'databases' ? this.databases().length : this.tab() === 'files' ? this.files().length : this.tab() === 'growth' ? this.growth().length : 0,
  );

  constructor() {
    // Disk space belongs to the server: another database on the same server shows the same thing.
    effect(() => {
      this.ctx.key();
      if (!this.ctx.ready()) return;
      untracked(() => {
        this.data.set(null);
        this.load();
      });
    });
  }

  load(refresh = false): void {
    this.loading.set(true);
    this.api.diskSpace(refresh).subscribe({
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

  /** Width of one part of a volume's bar, as a percentage of the volume. */
  share(part: number, total: number): number {
    return total > 0 ? (part / total) * 100 : 0;
  }

  /** Colour of a volume's free-space figure against the server's thresholds. */
  volumeLevel(v: StorageVolume): string {
    const t = this.data()?.thresholds;
    if (!t) return '';
    if (v.freePercent < t.volumeFreeErrorPercent || (v.daysUntilFull !== null && v.daysUntilFull < t.daysUntilFullError)) return 'bad';
    if (v.freePercent < t.volumeFreeWarningPercent || (v.daysUntilFull !== null && v.daysUntilFull < t.daysUntilFullWarning)) return 'warn';
    return '';
  }

  /** "about 5 months" for a number of days. */
  daysText(days: number | null): string {
    if (days === null) return 'no forecast';
    if (days < 60) return `about ${days} days`;
    if (days < 730) return `about ${Math.round(days / 30)} months`;
    return `about ${(days / 365).toFixed(1)} years`;
  }

  growthText(mbPerDay: number | null): string {
    if (mbPerDay === null) return '—';
    if (Math.abs(mbPerDay) < 1) return 'flat';
    return `${mbPerDay > 0 ? '+' : '−'}${fileSize(Math.abs(mbPerDay))} / day`;
  }

  usedPercent(d: StorageDatabase): number | null {
    return d.dataUsedMb === null || d.dataMb === 0 ? null : Math.round((d.dataUsedMb / d.dataMb) * 100);
  }

  /** The line of a database's size sparkline (scaled to its own smallest and largest day). */
  sparkPath(d: StorageDatabase): string | null {
    const t = d.trend;
    if (t.length < 2) return null;
    const first = Date.parse(t[0].day);
    const span = Date.parse(t[t.length - 1].day) - first || 1;
    // A change smaller than a few percent of the size is drawn nearly flat, not stretched to the full height.
    const low = Math.min(...t.map((p) => p.mb));
    const high = Math.max(...t.map((p) => p.mb));
    const range = Math.max(high - low, high * SPARKLINE_MIN_RANGE_SHARE, 1);
    const min = (low + high) / 2 - range / 2;
    const pad = 3;
    return t
      .map((p, i) => {
        const x = pad + ((Date.parse(p.day) - first) / span) * (SIZE_SPARKLINE.width - pad * 2);
        const y = SIZE_SPARKLINE.height - pad - ((p.mb - min) / range) * (SIZE_SPARKLINE.height - pad * 2);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }

  sparkTitle(d: StorageDatabase): string {
    const t = d.trend;
    if (t.length < 2) return 'Not enough full backups to show a trend';
    return `Full backup size: ${fileSize(t[0].mb)} on ${t[0].day} to ${fileSize(t[t.length - 1].mb)} on ${t[t.length - 1].day} (${t.length} backups)`;
  }

  /** Opens the export dialog for the open tab, as filtered. */
  openExport(): void {
    const d = this.data();
    const tab = this.tab();
    if (!d || tab === 'tempdb') return;
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
    const details: [string, string][] = [
      ['Server', d.server],
      ['Read at', d.checkedAt?.slice(0, 19) ?? ''],
      ['Volumes', (d.volumes ?? []).map((v) => `${v.mount} ${fileSize(v.freeMb)} free of ${fileSize(v.totalMb)}`).join('; ')],
    ];
    if (this.search().trim()) details.push(['Search', this.search().trim()]);
    const sets = {
      databases: { rows: this.databases(), excel: DATABASES_EXCEL, pdf: DATABASES_PDF, title: 'Database sizes', sheet: 'Databases', name: 'databases',
        note: `Used data is the space allocated inside the data files. Growth per day is the slope of the full backup sizes over the last ${d.trendDays} days.` },
      files: { rows: this.files(), excel: FILES_EXCEL, pdf: FILES_PDF, title: 'Data and log files', sheet: 'Files', name: 'files',
        note: 'Every data and log file with its size and growth setting, from sys.master_files.' },
      growth: { rows: this.growth(), excel: GROWTH_EXCEL, pdf: GROWTH_PDF, title: 'File growth events', sheet: 'Growth events', name: 'growth-events',
        note: `Automatic growth and shrink of files, from the default trace${d.growthEventsFrom ? ', which currently goes back to ' + d.growthEventsFrom.slice(0, 16) : ''}. Older events have been overwritten.` },
    }[tab];
    this.exporting.set({
      data: {
        rows: sets.rows,
        total: sets.rows.length,
        excel: sets.excel as ExportData['excel'],
        pdf: sets.pdf as ExportData['pdf'],
        pdfNote: 'The PDF is a landscape A4 list in the same colours as this page.',
      },
      info: {
        title: `${sets.title} — ${d.server}`,
        details,
        note: sets.note,
        fileBase: `sql-monitor-disk-space-${sets.name}-${d.server}-${stamp}`.replace(/[^\w.-]+/g, '_'),
        sheet: sets.sheet,
        theme: BRAND_THEME,
      },
    });
  }
}
