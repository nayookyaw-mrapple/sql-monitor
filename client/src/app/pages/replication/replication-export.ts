/** Columns of the Replication errors export. The files themselves are built by the shared history export code. */
import { ReplicationError } from '../../models';
import { ExportColumn } from '../sql-activity/history-export-files';

const codes = (e: ReplicationError) => [...new Set(e.lines.map((l) => l.code).filter(Boolean))].join(', ');
const text = (e: ReplicationError) => e.lines.map((l) => l.text).join('\n');

export const ERRORS_EXCEL: ExportColumn<ReplicationError>[] = [
  { header: 'When', width: 23, value: (e) => e.at },
  { header: 'Error id', width: 10, value: (e) => e.id, numeric: true },
  { header: 'Source', width: 16, value: (e) => e.source },
  { header: 'Error codes', width: 16, value: (e) => codes(e), tone: () => 'error' },
  { header: 'Message', width: 140, value: (e) => text(e) },
];

/** `width` here is a share of the page. */
export const ERRORS_PDF: ExportColumn<ReplicationError>[] = [
  { header: 'When', width: 12, value: (e) => e.at.slice(0, 19) },
  { header: 'Source', width: 10, value: (e) => e.source },
  { header: 'Codes', width: 9, value: (e) => codes(e), tone: () => 'error' },
  { header: 'Message', width: 69, value: (e) => text(e) },
];
