/** Columns of the Errors & failures export. The files themselves are built by the shared export code. */
import { ErrorRow, RecurringError, Severity } from '../../models';
import { ExportColumn, ExportTone } from '../sql-activity/history-export-files';

const TONE: Record<Severity, ExportTone> = { error: 'error', warning: 'warning', info: 'info' };
const clip = (s: string | null, max: number) => (!s ? '' : s.length > max ? `${s.slice(0, max - 1)}…` : s);
/** dbo.ma_ApplicationErrorT -> ma_ApplicationErrorT (msdb tables keep their database prefix). */
const table = (name: string) => (name.startsWith('dbo.') ? name.slice(4) : name);

export const ERRORS_EXCEL: ExportColumn<ErrorRow>[] = [
  { header: 'When', width: 23, value: (r) => r.at },
  { header: 'Severity', width: 10, value: (r) => r.severity.toUpperCase(), tone: (r) => TONE[r.severity] },
  { header: 'Source', width: 28, value: (r) => r.sourceLabel },
  { header: 'Category', width: 18, value: (r) => r.category },
  { header: 'Table', width: 30, value: (r) => table(r.table) },
  { header: 'Row', width: 26, value: (r) => r.key },
  { header: 'Origin', width: 40, value: (r) => r.origin },
  { header: 'Code', width: 14, value: (r) => r.code },
  { header: 'Message', width: 120, value: (r) => r.message },
  { header: 'User', width: 26, value: (r) => r.user },
];

/** `width` here is a share of the page. */
export const ERRORS_PDF: ExportColumn<ErrorRow>[] = [
  { header: 'When', width: 10, value: (r) => r.at?.slice(0, 19) ?? '' },
  { header: 'Severity', width: 7, value: (r) => r.severity.toUpperCase(), tone: (r) => TONE[r.severity] },
  { header: 'Source / table', width: 15, value: (r) => [r.sourceLabel, table(r.table), r.key].filter(Boolean).join('\n') },
  { header: 'Origin', width: 14, value: (r) => clip(r.origin, 120) },
  { header: 'Code', width: 6, value: (r) => r.code },
  { header: 'Message', width: 39, value: (r) => clip(r.message, 600) },
  { header: 'User', width: 9, value: (r) => r.user },
];

export const RECURRING_EXCEL: ExportColumn<RecurringError>[] = [
  { header: 'Times', width: 9, value: (r) => r.count, numeric: true },
  { header: 'Last seen', width: 23, value: (r) => r.lastAt },
  { header: 'First seen', width: 23, value: (r) => r.firstAt },
  { header: 'Source', width: 28, value: (r) => r.sourceLabel },
  { header: 'Category', width: 18, value: (r) => r.category },
  { header: 'Table', width: 30, value: (r) => table(r.table) },
  { header: 'Origin', width: 40, value: (r) => r.origin },
  { header: 'Message', width: 120, value: (r) => r.message },
];

export const RECURRING_PDF: ExportColumn<RecurringError>[] = [
  { header: 'Times', width: 6, value: (r) => r.count, numeric: true },
  { header: 'Last seen', width: 10, value: (r) => r.lastAt.slice(0, 19) },
  { header: 'First seen', width: 10, value: (r) => r.firstAt.slice(0, 19) },
  { header: 'Source / table', width: 16, value: (r) => [r.sourceLabel, table(r.table)].join('\n') },
  { header: 'Origin', width: 14, value: (r) => clip(r.origin, 120) },
  { header: 'Message', width: 44, value: (r) => clip(r.message, 600) },
];
