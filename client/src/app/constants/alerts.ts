/** New-error alerts (the bell in the top bar). */
import { SECOND_MS } from './time';

export type AlertKind = 'error' | 'login' | 'sql';

/** How often the app checks for new errors. */
export const ALERT_POLL_MS = 5 * SECOND_MS;
/** Newest items listed in the pop-up, and asked from each source. */
export const ALERT_PREVIEW_ITEMS = 30;
/** Days of login failures read on each check (the shortest the server offers). */
export const ALERT_LOGIN_FAILURE_DAYS = 1;

export const ALERT_KIND_LABEL: Record<AlertKind, string> = { error: 'Error', login: 'Login failure', sql: 'SQL failed' };
