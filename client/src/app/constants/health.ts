/** Replication health and Disk space pages: labels, colours and chart sizes. */

/** Badge class for a health level or an issue severity. */
export const HEALTH_CLASS: Record<string, string> = {
  ok: 'sev-ok',
  info: 'sev-info',
  warning: 'sev-warning',
  error: 'sev-error',
};

/** Words for the overall verdict. */
export const HEALTH_LABEL: Record<string, string> = {
  ok: 'Healthy',
  warning: 'Needs attention',
  error: 'Problem',
};

/** Badge class for a replication agent's status word. */
export const AGENT_STATUS_CLASS: Record<string, string> = {
  stopped: 'sev-error',
  failed: 'sev-error',
  retrying: 'sev-warning',
  'no history': 'sev-off',
  unknown: 'sev-off',
  started: 'sev-ok',
  succeeded: 'sev-ok',
  'in progress': 'sev-ok',
  idle: 'sev-ok',
};

/** Latency chart: drawing size in SVG units (it scales to the card's width). */
export const LATENCY_CHART = { width: 960, height: 220, left: 52, right: 16, top: 14, bottom: 28 } as const;

/** Latency chart: horizontal grid lines. */
export const LATENCY_CHART_TICKS = 4;

/** Database size sparkline: drawing size in SVG units. */
export const SIZE_SPARKLINE = { width: 120, height: 28 } as const;

/** Sparkline: the height stands for at least this share of the largest value, so small changes look small. */
export const SPARKLINE_MIN_RANGE_SHARE = 0.1;

/** Megabytes in a gigabyte. */
export const MB_PER_GB = 1024;

/** Replication errors shown before "Show all". */
export const REPLICATION_ERRORS_SHOWN = 10;

/** Disk space: which tab opens first. */
export const DISK_SPACE_TABS = ['databases', 'files', 'tempdb', 'growth'] as const;
export type DiskSpaceTab = (typeof DISK_SPACE_TABS)[number];
