/** Charts: colours and sizes. */

/**
 * Colours for the busiest apps, always handed out in this order. Eight is as many as stay tellable apart,
 * also for colour-blind readers; every app beyond them is grey. The values (light and dark) are the
 * --app-1 … --app-8 variables in the page's stylesheet.
 */
export const APP_COLORS = [
  'var(--app-1)',
  'var(--app-2)',
  'var(--app-3)',
  'var(--app-4)',
  'var(--app-5)',
  'var(--app-6)',
  'var(--app-7)',
  'var(--app-8)',
] as const;

/** Colour of every app that has none of its own, and of the "Other" slice. */
export const APP_OTHER_COLOR = 'var(--app-other)';

/** Donut of rows per app: centre and radii in SVG units (the drawing is 200 × 200). */
export const APP_PIE = { center: 100, outer: 92, inner: 56 } as const;
