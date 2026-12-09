import { Component, computed, input, output } from '@angular/core';
import { DecimalPipe } from '@angular/common';

@Component({
  selector: 'app-pager',
  imports: [DecimalPipe],
  templateUrl: './pager.html',
  styleUrl: './pager.scss',
})
export class Pager {
  readonly page = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly total = input.required<number>();
  readonly estimate = input(false);
  readonly sizes = input<number[]>([10, 25, 50, 100, 200, 500]);
  readonly pageChange = output<number>();
  readonly pageSizeChange = output<number>();

  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize())));
  readonly first = computed(() => (this.page() - 1) * this.pageSize() + 1);
  readonly last = computed(() => Math.min(this.total(), this.page() * this.pageSize()));

  /** Page numbers to show, 0 = gap. */
  readonly pages = computed(() => {
    const n = this.totalPages();
    const cur = this.page();
    const set = new Set<number>([1, n, cur - 2, cur - 1, cur, cur + 1, cur + 2]);
    const list = [...set].filter((p) => p >= 1 && p <= n).sort((a, b) => a - b);
    const out: number[] = [];
    list.forEach((p, i) => {
      if (i > 0 && p - list[i - 1] > 1) out.push(0);
      out.push(p);
    });
    return out;
  });

  go(p: number): void {
    const target = Math.min(Math.max(1, p), this.totalPages());
    if (target !== this.page()) this.pageChange.emit(target);
  }

  jump(e: Event): void {
    const el = e.target as HTMLInputElement;
    const v = Number.parseInt(el.value, 10);
    if (Number.isFinite(v)) this.go(v);
    else el.value = String(this.page());
  }
}
