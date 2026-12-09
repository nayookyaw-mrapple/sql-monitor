/** Columns of the Login failures export. The files themselves are built by the shared history export code. */
import { LoginFailureEvent, LoginFailureGroup } from '../../models';
import { ExportColumn } from '../sql-activity/history-export-files';

const client = (host: string | null, ip: string | null) => [host, ip].filter(Boolean).join('\n');

export const CAUSES_EXCEL: ExportColumn<LoginFailureGroup>[] = [
  { header: 'Last seen', width: 23, value: (g) => g.lastAt },
  { header: 'First seen', width: 23, value: (g) => g.firstAt },
  { header: 'Times', width: 9, value: (g) => g.count, numeric: true },
  { header: 'Server', width: 20, value: (g) => g.server },
  { header: 'Login', width: 28, value: (g) => g.login ?? '(not given)' },
  { header: 'Client host', width: 20, value: (g) => g.clientHost },
  { header: 'Client address', width: 16, value: (g) => g.clientIp },
  { header: 'Failure', width: 28, value: (g) => g.title, tone: () => 'error' },
  { header: 'Database', width: 20, value: (g) => g.database },
  { header: 'What SQL Server said', width: 60, value: (g) => g.reason },
  { header: 'Likely cause', width: 70, value: (g) => g.cause },
  { header: 'What to check', width: 90, value: (g) => g.check },
];

/** `width` here is a share of the page. */
export const CAUSES_PDF: ExportColumn<LoginFailureGroup>[] = [
  { header: 'Last seen', width: 9, value: (g) => g.lastAt.slice(0, 19) },
  { header: 'Server', width: 10, value: (g) => g.server },
  { header: 'Login', width: 11, value: (g) => g.login ?? '(not given)' },
  { header: 'Client', width: 9, value: (g) => client(g.clientHost, g.clientIp) },
  { header: 'Failure', width: 11, value: (g) => g.title.toUpperCase(), tone: () => 'error' },
  { header: 'What SQL Server said', width: 17, value: (g) => g.reason },
  { header: 'Likely cause and what to check', width: 24, value: (g) => `${g.cause}\n${g.check}` },
  { header: 'Times', width: 9, value: (g) => `${g.count}\nsince ${g.firstAt.slice(0, 16)}`, numeric: true },
];

export const LOG_EXCEL: ExportColumn<LoginFailureEvent>[] = [
  { header: 'When', width: 23, value: (e) => e.at },
  { header: 'Server', width: 20, value: (e) => e.server },
  { header: 'Login', width: 28, value: (e) => e.login ?? '(not given)' },
  { header: 'Client host', width: 20, value: (e) => e.clientHost },
  { header: 'Client address', width: 16, value: (e) => e.clientIp },
  { header: 'Error log line', width: 120, value: (e) => e.text },
];

export const LOG_PDF: ExportColumn<LoginFailureEvent>[] = [
  { header: 'When', width: 11, value: (e) => e.at.slice(0, 23) },
  { header: 'Server', width: 11, value: (e) => e.server },
  { header: 'Login', width: 14, value: (e) => e.login ?? '(not given)' },
  { header: 'Client', width: 11, value: (e) => client(e.clientHost, e.clientIp) },
  { header: 'Error log line', width: 53, value: (e) => e.text },
];
