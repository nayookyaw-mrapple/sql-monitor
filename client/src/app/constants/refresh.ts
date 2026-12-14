/** Auto-refresh: the intervals offered, and each page's own default. */
import { MINUTE_MS, SECOND_MS } from './time';

/** Choices in the auto-refresh picker. 0 is off. */
export const REFRESH_OPTIONS = [
  { ms: 0, label: 'Off' },
  { ms: 10 * SECOND_MS, label: 'Every 10 s' },
  { ms: 15 * SECOND_MS, label: 'Every 15 s' },
  { ms: 30 * SECOND_MS, label: 'Every 30 s' },
  { ms: MINUTE_MS, label: 'Every 1 min' },
  { ms: 5 * MINUTE_MS, label: 'Every 5 min' },
];

/** Supplier FTP: every refresh logs in to the suppliers' FTP servers, so only slow intervals are offered. 0 is off. */
export const SUPPLIER_FTP_REFRESH_OPTIONS = [
  { ms: 0, label: 'Off' },
  { ms: 5 * MINUTE_MS, label: 'Every 5 min' },
  { ms: 10 * MINUTE_MS, label: 'Every 10 min' },
];

/** Interval used by a page that does not set its own. */
export const DEFAULT_REFRESH_MS = 30 * SECOND_MS;

/** Per page: the name its chosen interval is remembered under, and the interval it starts with. */
export const PAGE_REFRESH = {
  activity: { key: 'activity', ms: 10 * SECOND_MS },
  agentJobs: { key: 'jobs', ms: 30 * SECOND_MS },
  diskSpace: { key: 'disk-space', ms: MINUTE_MS },
  dashboard: { key: 'dashboard', ms: 30 * SECOND_MS },
  errors: { key: 'errors', ms: 30 * SECOND_MS },
  latestChanges: { key: 'latest-changes', ms: 15 * SECOND_MS },
  loginFailures: { key: 'login-failures', ms: MINUTE_MS },
  procedures: { key: 'procedures', ms: MINUTE_MS },
  replication: { key: 'replication', ms: 15 * SECOND_MS },
  sqlActivity: { key: 'sql-activity', ms: 10 * SECOND_MS },
  // Off: the page logs in to the suppliers' FTP servers only when it is opened or Refresh is pressed.
  supplierFtp: { key: 'supplier-ftp', ms: 0 },
} as const;
