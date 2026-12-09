import { DecimalPipe } from '@angular/common';
import { Component, computed, input, output, signal } from '@angular/core';
import { APP_COLORS, APP_OTHER_COLOR, APP_PIE, BREAKDOWN_BARS_SHOWN, BREAKDOWN_CARDS_SHOWN } from '../constants';

/** One thing being counted: an application, a login, ... */
export interface BreakdownItem {
  name: string;
  value: number;
  /** Extra words on the card after the share, e.g. "seen 2,310×". */
  note?: string;
  /** Extra words in the hover text. */
  detail?: string;
}

/** One slice of the donut: from `start` (share of the circle, 0 at the top, clockwise) covering `share` of it. */
function donutSlice(start: number, share: number): string {
  const { center, outer, inner } = APP_PIE;
  const point = (turn: number, r: number) => {
    const angle = turn * 2 * Math.PI - Math.PI / 2;
    return `${(center + r * Math.cos(angle)).toFixed(2)},${(center + r * Math.sin(angle)).toFixed(2)}`;
  };
  const end = start + share;
  const large = share > 0.5 ? 1 : 0;
  return `M${point(start, outer)} A${outer},${outer} 0 ${large} 1 ${point(end, outer)} L${point(end, inner)} A${inner},${inner} 0 ${large} 0 ${point(start, inner)} Z`;
}

/**
 * "By app", "By login": how a total splits over named things, as cards, a donut and a bar chart.
 * Click a card, slice, legend entry or bar to pick that one; click it again to clear.
 *
 * The eight largest each get a colour and keep it while they stay among the eight; the rest are grey and
 * form one "Other" slice, because more colours than that cannot be told apart.
 */
@Component({
  selector: 'app-breakdown',
  imports: [DecimalPipe],
  templateUrl: './breakdown.html',
  styleUrl: './breakdown.scss',
})
export class Breakdown {
  /** "By app". */
  readonly heading = input.required<string>();
  /** What one item is, singular and plural: ['app', 'apps']. */
  readonly noun = input.required<[string, string]>();
  /** What is counted: "rows", "failed logins". */
  readonly unit = input.required<string>();
  /** Largest first. */
  readonly items = input.required<BreakdownItem[]>();
  /** Everything counted, including what belongs to no item. Defaults to the sum of the items. */
  readonly total = input<number | null>(null);
  /** Words after the counts in the heading, e.g. "follows the period and filters below". */
  readonly hint = input('');
  /** Leave the cards out where the page already has its own cards for the same things. */
  readonly showCards = input(true);
  /** The picked item's name, or '' for none. */
  readonly selected = input('');
  readonly pick = output<string>();

  protected readonly showAll = signal(false);

  protected readonly sum = computed(() => this.total() ?? this.items().reduce((s, x) => s + x.value, 0));
  /** Counted but belonging to no item. */
  protected readonly unnamed = computed(() => Math.max(0, this.sum() - this.items().reduce((s, x) => s + x.value, 0)));

  /** Colour slot per item name. An item that had a colour last time keeps it; a newcomer takes a free one. */
  private previousSlots = new Map<string, number>();
  private readonly slots = computed(() => {
    const top = this.items().slice(0, APP_COLORS.length).map((x) => x.name.toLowerCase());
    const next = new Map<string, number>();
    for (const name of top) if (this.previousSlots.has(name)) next.set(name, this.previousSlots.get(name)!);
    const free = APP_COLORS.map((_, i) => i).filter((i) => ![...next.values()].includes(i));
    for (const name of top) if (!next.has(name)) next.set(name, free.shift()!);
    this.previousSlots = next;
    return next;
  });

  protected readonly cards = computed(() => (this.showAll() ? this.items() : this.items().slice(0, BREAKDOWN_CARDS_SHOWN)));
  /** Items "Show all" would add: beyond the cards, or beyond the bars when there are no cards. */
  protected readonly hidden = computed(() => Math.max(0, this.items().length - (this.showCards() ? BREAKDOWN_CARDS_SHOWN : BREAKDOWN_BARS_SHOWN)));

  protected readonly bars = computed(() => {
    const all = this.items();
    const max = Math.max(1, ...all.map((x) => x.value));
    return (this.showAll() ? all : all.slice(0, BREAKDOWN_BARS_SHOWN)).map((x) => ({ ...x, width: Math.max(0.5, (x.value / max) * 100) }));
  });

  /** Donut slices: the coloured items, then everything else as one grey slice. */
  protected readonly pie = computed(() => {
    const total = this.sum();
    if (total <= 0) return null;
    const slots = this.slots();
    const named = this.items().filter((x) => slots.has(x.name.toLowerCase()));
    const rest = total - named.reduce((s, x) => s + x.value, 0);
    const parts = named.map((x) => ({ name: x.name as string | null, label: x.name, value: x.value, color: this.color(x.name) }));
    if (rest > 0) {
      const others = this.items().length - named.length;
      const [one, many] = this.noun();
      parts.push({ name: null, label: others > 0 ? `Other (${others} ${others === 1 ? one : many})` : `No ${one} name`, value: rest, color: APP_OTHER_COLOR });
    }
    let start = 0;
    return parts.map((p) => {
      const share = p.value / total;
      const slice = { ...p, percent: share >= 0.01 ? String(Math.round(share * 100)) : '<1', path: donutSlice(start, Math.min(share, 0.9999)) };
      start += share;
      return slice;
    });
  });
  protected readonly pieSummary = computed(() => (this.pie() ?? []).map((s) => `${s.label} ${s.percent}%`).join(', '));

  /** The colour of an item; grey for those beyond the coloured ones. */
  color(name: string): string {
    const slot = this.slots().get(name.toLowerCase());
    return slot === undefined ? APP_OTHER_COLOR : APP_COLORS[slot];
  }

  isSelected(name: string): boolean {
    return this.selected().toLowerCase() === name.toLowerCase();
  }

  /** Share of the total as a whole percentage (at least 1 for anything counted). */
  share(value: number): number {
    const total = this.sum();
    return total > 0 ? Math.max(1, Math.round((value / total) * 100)) : 0;
  }

  title(x: BreakdownItem): string {
    return `${x.name}: ${x.value.toLocaleString()} ${this.unit()} (${this.share(x.value)}%)${x.detail ? ', ' + x.detail : ''}`;
  }
}
