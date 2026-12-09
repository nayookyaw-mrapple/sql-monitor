/** Page sizes of the lists. */

/** Rows per page a list starts with. */
export const DEFAULT_PAGE_SIZE = 50;

/** Rows-per-page choices offered by the pager. */
export const PAGE_SIZES = {
  standard: [25, 50, 100, 200],
  /** Lists whose rows are tall or slow to load. */
  short: [25, 50, 100],
  /** The table list, which is long and light. */
  tables: [25, 50, 100, 200, 500],
};

/** Latest changes: rows read from each history table. */
export const LATEST_CHANGES_PER_TABLE = 25;
/** SQL activity: deadlocks per page. */
export const DEADLOCK_PAGE_SIZE = 25;
/** App bars shown in the history bar chart before "Show all". */
export const APP_BARS_SHOWN = 10;
/** App cards shown above the history list before "Show all". */
export const APP_CARDS_SHOWN = 6;
/** SQL Agent jobs: runs shown in the detail panel before "show all". */
export const JOB_RUNS_SHOWN = 15;
