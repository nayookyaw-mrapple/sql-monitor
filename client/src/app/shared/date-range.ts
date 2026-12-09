import { Component, computed, effect, input, output, signal } from '@angular/core';
import { CUSTOM_RANGE_DEFAULT_DAYS, DAY_MS, DEFAULT_RANGE, HOUR_MS, RANGE_PRESETS, RangeKey } from '../constants';

const pad = (n: number) => String(n).padStart(2, '0');

/** Local date-time in the format <input type="datetime-local"> and the API both use: YYYY-MM-DDTHH:mm */
export function localInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function normalizeRange(v: string | null | undefined): RangeKey {
  return RANGE_PRESETS.some((p) => p.key === v) ? (v as RangeKey) : DEFAULT_RANGE;
}

/**
 * Turn a range into API from/to values. Presets are rolling windows, recalculated on every call,
 * so auto-refresh keeps "last 7 days" up to date.
 */
export function resolveRange(range: RangeKey, from?: string | null, to?: string | null): { from?: string; to?: string } {
  if (range === 'custom') return { from: from || undefined, to: to || undefined };
  const hours = RANGE_PRESETS.find((p) => p.key === range)?.hours;
  if (!hours) return {};
  return { from: localInput(new Date(Date.now() - hours * HOUR_MS)) };
}

export interface RangeChange {
  range: RangeKey;
  from: string | null;
  to: string | null;
}

function pretty(v: string): string {
  return v.replace('T', ' ');
}

@Component({
  selector: 'app-date-range',
  templateUrl: './date-range.html',
  styleUrl: './date-range.scss',
})
export class DateRange {
  readonly range = input<RangeKey>(DEFAULT_RANGE);
  readonly from = input<string | null | undefined>(null);
  readonly to = input<string | null | undefined>(null);
  readonly rangeChange = output<RangeChange>();

  protected readonly presets = RANGE_PRESETS;
  protected readonly draftFrom = signal('');
  protected readonly draftTo = signal('');

  protected readonly summary = computed(() => {
    const r = this.range();
    if (r === 'all') return 'Showing all time';
    if (r === 'custom') {
      const f = this.from();
      const t = this.to();
      if (f && t) return `Showing ${pretty(f)} → ${pretty(t)}`;
      if (f) return `Showing since ${pretty(f)}`;
      if (t) return `Showing up to ${pretty(t)}`;
      return 'Pick a start and/or end time';
    }
    const { from } = resolveRange(r);
    return `Showing since ${pretty(from!)}`;
  });

  constructor() {
    // Keep the custom inputs in sync with the applied range.
    effect(() => {
      this.draftFrom.set(this.from() ?? '');
      this.draftTo.set(this.to() ?? '');
    });
  }

  pick(key: RangeKey): void {
    if (key === 'custom') {
      // Start the custom range from the window currently shown, so the user only has to adjust it.
      if (!this.draftFrom() && !this.draftTo()) {
        this.draftFrom.set(resolveRange(this.range()).from ?? localInput(new Date(Date.now() - CUSTOM_RANGE_DEFAULT_DAYS * DAY_MS)));
        this.draftTo.set(localInput(new Date()));
      }
      if (this.range() !== 'custom') this.rangeChange.emit({ range: 'custom', from: this.draftFrom() || null, to: this.draftTo() || null });
      return;
    }
    this.rangeChange.emit({ range: key, from: null, to: null });
  }

  applyCustom(): void {
    let f = this.draftFrom();
    let t = this.draftTo();
    if (f && t && f > t) [f, t] = [t, f];
    this.rangeChange.emit({ range: 'custom', from: f || null, to: t || null });
  }
}
