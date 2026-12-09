/** The date-range picker: its choices and its default. */

export type RangeKey = '24h' | '7d' | '30d' | 'all' | 'custom';

export const DEFAULT_RANGE: RangeKey = '7d';

/** The buttons of the picker. `hours` is the length of a rolling window; without it the range is open or custom. */
export const RANGE_PRESETS: { key: RangeKey; label: string; hours?: number }[] = [
  { key: '24h', label: '24 h', hours: 24 },
  { key: '7d', label: '7 days', hours: 24 * 7 },
  { key: '30d', label: '30 days', hours: 24 * 30 },
  { key: 'all', label: 'All time' },
  { key: 'custom', label: 'Custom…' },
];

/** Days a custom range starts with when none is set yet. */
export const CUSTOM_RANGE_DEFAULT_DAYS = 7;
