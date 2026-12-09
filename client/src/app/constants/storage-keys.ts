/** Names under which the app remembers choices in the browser (localStorage). Changing one forgets what was saved. */
export const STORAGE_KEYS = {
  /** Selected database, site and season. */
  context: 'nay-monitor.context',
  /** Dashboard: newest or oldest first. */
  dashboardOrder: 'nay-monitor.dashboard.order',
  /** Errors page: time of the newest error already seen. */
  errorsLastSeen: 'nay-monitor.errors.lastSeen',
  /** Login failures: chosen period in days. */
  loginFailureDays: 'nay-monitor.login-failures.days',
  /** Procedure usage: chosen view. */
  procedureView: 'nay-monitor.procedures.view',
  /** SQL activity: this database or the whole server. */
  sqlScope: 'nay-monitor.sql-scope',
  /** SQL activity: open tab. */
  sqlTab: 'nay-monitor.sql-tab',
  /** New-error alerts: "do not pop up, only count". */
  alertsMuted: 'sqlmonitor.alerts.muted',
  /** Auto-refresh: start of the name each page's chosen interval is saved under; the page's own key follows. */
  autoRefreshPrefix: 'nay-monitor.refresh.',
} as const;
