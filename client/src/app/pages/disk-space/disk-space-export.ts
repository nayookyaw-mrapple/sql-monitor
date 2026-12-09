/** Columns of the Disk space exports, and the size format the page shares with them. */
import { FileGrowthEvent, StorageDatabase, StorageFile } from '../../models';
import { ExportColumn } from '../sql-activity/history-export-files';
import { MB_PER_GB } from '../../constants';

/** "850 MB", "12.4 GB", "1.2 TB". */
export function fileSize(mb: number | null | undefined): string {
  if (mb === null || mb === undefined) return '—';
  if (Math.abs(mb) < MB_PER_GB) return `${Math.round(mb).toLocaleString()} MB`;
  const gb = mb / MB_PER_GB;
  if (Math.abs(gb) < MB_PER_GB) return `${gb.toFixed(1)} GB`;
  return `${(gb / MB_PER_GB).toFixed(2)} TB`;
}

const percentUsed = (d: StorageDatabase) => (d.dataUsedMb === null || d.dataMb === 0 ? null : Math.round((d.dataUsedMb / d.dataMb) * 100));

export const DATABASES_EXCEL: ExportColumn<StorageDatabase>[] = [
  { header: 'Database', width: 30, value: (d) => d.name },
  { header: 'State', width: 12, value: (d) => d.state },
  { header: 'Data files (MB)', width: 16, value: (d) => d.dataMb, numeric: true },
  { header: 'Data used (MB)', width: 16, value: (d) => d.dataUsedMb, numeric: true },
  { header: 'Data used %', width: 12, value: (d) => percentUsed(d), numeric: true },
  { header: 'Log files (MB)', width: 15, value: (d) => d.logMb, numeric: true },
  { header: 'Log used (MB)', width: 14, value: (d) => d.logUsedMb, numeric: true },
  { header: 'Log used %', width: 11, value: (d) => d.logUsedPercent, numeric: true },
  { header: 'Recovery', width: 12, value: (d) => d.recovery },
  { header: 'Log waiting on', width: 22, value: (d) => d.logWait },
  { header: 'Growth (MB per day)', width: 19, value: (d) => d.growthMbPerDay, numeric: true },
];

/** `width` here is a share of the page. */
export const DATABASES_PDF: ExportColumn<StorageDatabase>[] = [
  { header: 'Database', width: 22, value: (d) => d.name },
  { header: 'Data files', width: 11, value: (d) => fileSize(d.dataMb), numeric: true },
  { header: 'Data used', width: 14, value: (d) => (d.dataUsedMb === null ? '—' : `${fileSize(d.dataUsedMb)} (${percentUsed(d)}%)`), numeric: true },
  { header: 'Log files', width: 11, value: (d) => fileSize(d.logMb), numeric: true },
  { header: 'Log used', width: 9, value: (d) => (d.logUsedPercent === null ? '—' : `${d.logUsedPercent}%`), numeric: true },
  { header: 'Recovery', width: 9, value: (d) => d.recovery },
  { header: 'Log waiting on', width: 12, value: (d) => d.logWait },
  { header: 'Growth per day', width: 12, value: (d) => (d.growthMbPerDay === null ? '—' : `${d.growthMbPerDay > 0 ? '+' : ''}${fileSize(d.growthMbPerDay)}`), numeric: true },
];

export const FILES_EXCEL: ExportColumn<StorageFile>[] = [
  { header: 'Database', width: 28, value: (f) => f.db },
  { header: 'File', width: 28, value: (f) => f.name },
  { header: 'Type', width: 8, value: (f) => f.type },
  { header: 'Size (MB)', width: 12, value: (f) => f.sizeMb, numeric: true },
  { header: 'Grows by', width: 11, value: (f) => f.growth },
  { header: 'Next growth (MB)', width: 17, value: (f) => f.nextGrowthMb, numeric: true },
  { header: 'Largest allowed (MB)', width: 20, value: (f) => f.maxMb, numeric: true },
  { header: 'Volume', width: 9, value: (f) => f.mount },
  { header: 'Path', width: 60, value: (f) => f.path },
  { header: 'State', width: 10, value: (f) => f.state },
];

export const FILES_PDF: ExportColumn<StorageFile>[] = [
  { header: 'Database', width: 18, value: (f) => f.db },
  { header: 'File', width: 18, value: (f) => f.name },
  { header: 'Type', width: 6, value: (f) => f.type },
  { header: 'Size', width: 10, value: (f) => fileSize(f.sizeMb), numeric: true },
  { header: 'Grows by', width: 8, value: (f) => f.growth },
  { header: 'Next growth', width: 10, value: (f) => (f.nextGrowthMb ? fileSize(f.nextGrowthMb) : '—'), numeric: true },
  { header: 'Path', width: 30, value: (f) => f.path },
];

export const GROWTH_EXCEL: ExportColumn<FileGrowthEvent>[] = [
  { header: 'When', width: 23, value: (e) => e.at },
  { header: 'Event', width: 10, value: (e) => e.kind, tone: (e) => (e.kind === 'grow' ? 'warning' : 'info') },
  { header: 'File type', width: 10, value: (e) => e.fileType },
  { header: 'Database', width: 26, value: (e) => e.db },
  { header: 'File', width: 28, value: (e) => e.file },
  { header: 'Size change (MB)', width: 17, value: (e) => e.mb, numeric: true },
  { header: 'Took (ms)', width: 11, value: (e) => e.ms, numeric: true },
  { header: 'Application', width: 50, value: (e) => e.app },
  { header: 'Login', width: 26, value: (e) => e.login },
];

export const GROWTH_PDF: ExportColumn<FileGrowthEvent>[] = [
  { header: 'When', width: 13, value: (e) => e.at.slice(0, 19) },
  { header: 'Event', width: 9, value: (e) => `${e.fileType} ${e.kind}`.toUpperCase(), tone: (e) => (e.kind === 'grow' ? 'warning' : 'info') },
  { header: 'Database', width: 16, value: (e) => e.db },
  { header: 'File', width: 16, value: (e) => e.file },
  { header: 'Size change', width: 9, value: (e) => fileSize(e.mb), numeric: true },
  { header: 'Took', width: 7, value: (e) => (e.ms === null ? '—' : `${e.ms} ms`), numeric: true },
  { header: 'Application / login', width: 30, value: (e) => [e.app, e.login].filter(Boolean).join('\n') },
];
