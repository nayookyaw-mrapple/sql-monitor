/** Excel and PDF export: limits and colours. Colours are [red, green, blue]. */

export type Rgb = readonly [number, number, number];

/** Rows shown in the Excel preview (the file itself holds all of them). */
export const EXPORT_PREVIEW_ROWS = 100;
/** A PDF much longer than this is slow to build and nobody reads it; Excel takes everything. */
export const PDF_MAX_ROWS = 5000;
/** Errors & failures export: the newest rows taken at most, read from the API this many at a time (its largest page). */
export const ERRORS_EXPORT_MAX_ROWS = 5000;
export const ERRORS_EXPORT_PAGE_SIZE = 500;
/** Excel refuses cells longer than this. */
export const EXCEL_MAX_CELL_LENGTH = 32_767;
export const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Header and stripe of an export that sets no theme. */
export const DEFAULT_EXPORT_ACCENT: Rgb = [47, 111, 222];
export const DEFAULT_EXPORT_STRIPE: Rgb = [246, 248, 251];

/** The app's own colours (Mr Apple red), for pages whose export should look like the screen. */
export const BRAND_THEME: { accent: Rgb; stripe: Rgb } = { accent: [200, 16, 46], stripe: [251, 243, 244] };

/** Fill and text colour of a toned cell: the same pairs as the labels on screen. */
export const EXPORT_TONES: Record<'error' | 'warning' | 'ok' | 'info' | 'off', { fill: Rgb; text: Rgb }> = {
  error: { fill: [253, 236, 236], text: [155, 35, 35] },
  warning: { fill: [255, 246, 224], text: [122, 88, 0] },
  ok: { fill: [223, 239, 230], text: [27, 138, 75] },
  info: { fill: [232, 240, 253], text: [29, 76, 156] },
  off: { fill: [244, 246, 249], text: [107, 115, 133] },
};

/** PDF page layout, in points. */
export const PDF_MARGIN = 28;
export const PDF_BODY_FONT_SIZE = 7;
