/** Columns of the Procedure usage export. The files themselves are built by the shared export code. */
import { ProcUsage } from '../../models';
import { ExportColumn } from '../sql-activity/history-export-files';

/** Who was last seen running it: the Agent job when there is one, else the application. */
const via = (p: ProcUsage) => (p.lastJob ? `Agent job: ${p.lastJob}` : (p.lastApp ?? ''));
const unused = (p: ProcUsage) => (p.lastUsed ? null : ('off' as const));

export const PROCS_EXCEL: ExportColumn<ProcUsage>[] = [
  { header: 'Procedure', width: 52, value: (p) => p.procName },
  { header: 'Last used', width: 23, value: (p) => p.lastUsed ?? 'No use recorded', tone: unused },
  { header: 'Last run (SQL Server)', width: 23, value: (p) => p.lastRun },
  { header: 'Last seen (history)', width: 23, value: (p) => p.lastSeen },
  { header: 'Last login', width: 28, value: (p) => p.lastLogin },
  { header: 'Last host', width: 24, value: (p) => p.lastHost },
  { header: 'Last app', width: 30, value: (p) => p.lastApp },
  { header: 'Last Agent job', width: 40, value: (p) => p.lastJob },
  { header: 'Executions', width: 12, value: (p) => p.executions, numeric: true },
  { header: 'Counted since', width: 21, value: (p) => p.cachedAt },
  { header: 'Seen in history', width: 15, value: (p) => p.seen, numeric: true },
  { header: 'Different logins', width: 15, value: (p) => p.logins, numeric: true },
  { header: 'Procedure changed', width: 21, value: (p) => p.modifiedAt },
];

/** `width` here is a share of the page. */
export const PROCS_PDF: ExportColumn<ProcUsage>[] = [
  { header: 'Procedure', width: 27, value: (p) => p.procName },
  { header: 'Last used', width: 12, value: (p) => p.lastUsed?.slice(0, 19) ?? 'NO USE RECORDED', tone: unused },
  {
    header: 'Used by (last seen)',
    width: 28,
    value: (p) =>
      p.lastLogin
        ? [p.lastLogin, [via(p), p.lastHost].filter(Boolean).join(' @ '), p.lastSeen?.slice(0, 19)].filter(Boolean).join('\n')
        : p.lastUsed
          ? 'not caught by the history'
          : '',
  },
  { header: 'Executions', width: 11, value: (p) => (p.executions === null ? '' : p.executions.toLocaleString() + (p.cachedAt ? `\nsince ${p.cachedAt.slice(0, 16)}` : '')), numeric: true },
  { header: 'Seen in history', width: 10, value: (p) => (p.seen ? p.seen.toLocaleString() + (p.logins > 1 ? `\n${p.logins} logins` : '') : ''), numeric: true },
  { header: 'Procedure changed', width: 12, value: (p) => p.modifiedAt?.slice(0, 16) ?? '' },
];
