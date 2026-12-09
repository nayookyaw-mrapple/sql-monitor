/** Login failures page. */

/** Periods the page offers. The server accepts exactly these numbers of days. */
export const LOGIN_FAILURE_DAY_CHOICES = [
  { days: 1, label: '24 h' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
];

/** Period shown when none was chosen before. */
export const LOGIN_FAILURE_DEFAULT_DAYS = 7;

/** Name shown for failed logins whose error log line names no login. */
export const NO_LOGIN_NAME = '(not given)';
