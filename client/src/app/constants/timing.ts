/** How long the app waits before doing something by itself. */
import { SECOND_MS } from './time';

/** How long "✓ Copied" stays on a copy button. */
export const COPIED_FEEDBACK_MS = 1500;
/** Wait this long after the last key press before a search box reloads its page. */
export const SEARCH_DEBOUNCE_MS = 350;
/** Clocks and countdowns on screen move once a second. */
export const CLOCK_TICK_MS = SECOND_MS;
/** The error count beside "Errors & failures" in the menu is reloaded this often. */
export const MENU_ERROR_COUNT_REFRESH_MS = 60 * SECOND_MS;
/** While the server is still scanning for changed tables, the dashboard looks again after this long. */
export const DASHBOARD_SCAN_RECHECK_MS = 4 * SECOND_MS;
/** A downloaded file's temporary address is released this long after the download starts. */
export const DOWNLOAD_URL_RELEASE_MS = 10 * SECOND_MS;
/** Pause that lets "Building the PDF…" appear before the layout work blocks the page. */
export const PDF_BUILD_PAINT_DELAY_MS = 30;
/** Interval assumed for the history sampler when the server has not said. */
export const DEFAULT_SAMPLER_INTERVAL_MS = 5 * SECOND_MS;
