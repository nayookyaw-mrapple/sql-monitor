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
/** Breakdown (By app, By login): bars shown before "Show all". */
export const BREAKDOWN_BARS_SHOWN = 9;
/** Breakdown (By app, By login): cards shown before "Show all". */
export const BREAKDOWN_CARDS_SHOWN = 8;
/** SQL Agent jobs: runs shown in the detail panel before "show all". */
export const JOB_RUNS_SHOWN = 15;

/** Supplier FTP: files listed per folder before "Show all". */
export const SUPPLIER_FTP_ROWS = 25;
