/** SQL Agent jobs: how each outcome is named, coloured and ordered. */
import type { JobStatus } from '../models';

/** Default order: what needs attention first. */
export const JOB_STATUS_RANK: Record<JobStatus, number> = { failed: 0, retry: 1, cancelled: 1, running: 2, succeeded: 3, never: 4 };

export const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  failed: 'Failed',
  retry: 'Retrying',
  cancelled: 'Cancelled',
  running: 'Running',
  succeeded: 'Succeeded',
  never: 'Never run',
};

/** CSS class of the outcome label on screen. */
export const JOB_STATUS_CLASS: Record<JobStatus, string> = {
  failed: 'sev-error',
  retry: 'sev-warning',
  cancelled: 'sev-warning',
  running: 'sev-info',
  succeeded: 'sev-ok',
  never: 'sev-off',
};

/** Colour of the outcome cell in an export: the same as the label on screen. */
export const JOB_STATUS_TONE: Record<JobStatus, 'error' | 'warning' | 'ok' | 'info' | 'off'> = {
  failed: 'error',
  retry: 'warning',
  cancelled: 'warning',
  running: 'info',
  succeeded: 'ok',
  never: 'off',
};
