/** Columns of the SQL Agent jobs export. The files themselves are built by the shared export code. */
import { AgentJob } from '../../models';
import { duration } from '../../shared/format';
import { ExportColumn } from '../sql-activity/history-export-files';
import { JOB_STATUS_LABEL, JOB_STATUS_TONE, SECOND_MS } from '../../constants';

const outcome = (j: AgentJob) => JOB_STATUS_LABEL[j.status] + (j.enabled ? '' : ' (switched off)');
const stepFailures = (j: AgentJob) => j.stepFailures.map((f) => `${f.step}${f.at ? ` (${f.at.slice(0, 16)})` : ''}`).join('; ');
const took = (j: AgentJob) => (j.lastSeconds === null ? '' : duration(j.lastSeconds * SECOND_MS));
const clip = (s: string | null, max: number) => (!s ? '' : s.length > max ? `${s.slice(0, max - 1)}…` : s);
/** The failing step and what it said when there is one, else the job's own outcome message. */
const message = (j: AgentJob) =>
  j.failedStep
    ? `Step ${j.failedStep}: ${j.failedMessage ?? ''}`
    : (j.stepFailures.length ? `Step failed in its last run: ${stepFailures(j)}\n` : '') + (j.lastMessage ?? '');
const runs = (j: AgentJob) => [...j.procs, ...j.files];

export const JOBS_EXCEL: ExportColumn<AgentJob>[] = [
  { header: 'Job', width: 46, value: (j) => j.name },
  { header: 'Last outcome', width: 16, value: (j) => JOB_STATUS_LABEL[j.status], tone: (j) => JOB_STATUS_TONE[j.status] },
  { header: 'Enabled', width: 9, value: (j) => (j.enabled ? 'Yes' : 'No'), tone: (j) => (j.enabled ? null : 'off') },
  { header: 'Active schedules', width: 30, value: (j) => (j.schedules === null ? '' : j.schedules.join(', ') || 'None') },
  { header: 'Last changed', width: 21, value: (j) => j.modifiedAt },
  { header: 'Last run', width: 21, value: (j) => j.lastRunAt },
  { header: 'Last run started by', width: 30, value: (j) => j.startedBy },
  { header: 'Last run stopped by', width: 22, value: (j) => j.stoppedByPerson },
  { header: 'Took', width: 13, value: took, numeric: true },
  { header: 'Took (seconds)', width: 14, value: (j) => j.lastSeconds, numeric: true },
  { header: 'Running since', width: 21, value: (j) => j.runningSince },
  { header: 'Next run', width: 21, value: (j) => j.nextRunAt },
  { header: 'Runs (7 days)', width: 13, value: (j) => j.runs7d, numeric: true },
  { header: 'Failed (7 days)', width: 14, value: (j) => j.failed7d, numeric: true, tone: (j) => (j.failed7d > 0 ? 'error' : null) },
  { header: 'Last failed', width: 21, value: (j) => j.lastFailedAt },
  { header: 'Failed step', width: 30, value: (j) => j.failedStep },
  { header: 'Step error', width: 90, value: (j) => j.failedMessage },
  { header: 'Steps that failed in their last run', width: 50, value: stepFailures, tone: (j) => (j.stepFailures.length ? 'error' : null) },
  { header: 'Job message', width: 90, value: (j) => j.lastMessage },
  { header: 'Procedures', width: 50, value: (j) => j.procs.join(', ') },
  { header: 'Files and packages', width: 50, value: (j) => j.files.join(', ') },
  { header: 'Step types', width: 24, value: (j) => j.kinds.join(', ') },
  { header: 'Steps', width: 7, value: (j) => j.steps, numeric: true },
  { header: 'Category', width: 24, value: (j) => j.category },
  { header: 'Owner', width: 24, value: (j) => j.owner },
  { header: 'Description', width: 60, value: (j) => j.description },
];

/** `width` here is a share of the page. */
export const JOBS_PDF: ExportColumn<AgentJob>[] = [
  { header: 'Job', width: 19, value: (j) => [j.name, j.category].filter(Boolean).join('\n') },
  { header: 'What it runs', width: 17, value: (j) => clip(runs(j).slice(0, 3).join('\n') || j.preview, 200) + (runs(j).length > 3 ? `\n+${runs(j).length - 3} more` : '') },
  { header: 'Last outcome', width: 9, value: (j) => outcome(j).toUpperCase(), tone: (j) => JOB_STATUS_TONE[j.status] },
  { header: 'Last run', width: 10, value: (j) => (j.runningSince ? `running since\n${j.runningSince.slice(0, 19)}` : (j.lastRunAt?.slice(0, 19) ?? '')) },
  { header: 'Took', width: 6, value: took, numeric: true },
  { header: 'Next run', width: 9, value: (j) => j.nextRunAt?.slice(0, 16) ?? (!j.enabled ? 'switched off' : 'not scheduled') },
  { header: '7 days', width: 6, value: (j) => (j.failed7d ? `${j.runs7d} runs\n${j.failed7d} failed` : `${j.runs7d} runs`), numeric: true, tone: (j) => (j.failed7d > 0 ? 'error' : null) },
  { header: 'Error / message', width: 24, value: (j) => clip(message(j), 320) },
];
