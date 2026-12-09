import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/api.service';
import { ContextService } from '../../core/context.service';
import { TableSummary } from '../../models';
import { AgoPipe, CompactPipe } from '../../shared/format';
import { Pager } from '../../shared/pager';
import { DEFAULT_PAGE_SIZE, MODULE_NAMES, PAGE_SIZES, RLS_LABEL } from '../../constants';

type SortKey = 'name' | 'rowCount' | 'lastChange' | 'module';

@Component({
  selector: 'app-tables',
  imports: [RouterLink, DecimalPipe, AgoPipe, CompactPipe, Pager],
  templateUrl: './tables.html',
  styleUrl: './tables.scss',
})
export class Tables {
  protected readonly pageSizes = PAGE_SIZES.tables;
  /** Route param from /modules/:module (bound via withComponentInputBinding). */
  readonly module = input<string | undefined>();

  private readonly api = inject(ApiService);
  private readonly ctx = inject(ContextService);
  protected readonly moduleNames = MODULE_NAMES;
  protected readonly rlsLabel = RLS_LABEL;

  protected readonly tables = signal<TableSummary[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly search = signal('');
  protected readonly onlyChanged = signal(false);
  protected readonly sort = signal<SortKey>('name');
  protected readonly dir = signal<1 | -1>(1);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(DEFAULT_PAGE_SIZE);

  protected readonly filtered = computed(() => {
    const s = this.search().trim().toLowerCase();
    const key = this.sort();
    const dir = this.dir();
    return this.tables()
      .filter((t) => !s || t.name.toLowerCase().includes(s))
      .filter((t) => !this.onlyChanged() || t.lastChange || t.isLarge)
      .sort((a, b) => {
        const av = a[key] ?? '';
        const bv = b[key] ?? '';
        return (typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv))) * dir;
      });
  });
  protected readonly pageRows = computed(() => {
    const start = (this.page() - 1) * this.pageSize();
    return this.filtered().slice(start, start + this.pageSize());
  });

  constructor() {
    effect(() => {
      const module = this.module();
      this.ctx.key();
      untracked(() => {
        this.page.set(1);
        this.load(module);
      });
    });
  }

  sortBy(key: SortKey): void {
    if (this.sort() === key) this.dir.set(this.dir() === 1 ? -1 : 1);
    else {
      this.sort.set(key);
      this.dir.set(key === 'name' || key === 'module' ? 1 : -1);
    }
    this.page.set(1);
  }

  arrow(key: SortKey): string {
    return this.sort() === key ? (this.dir() === 1 ? '▲' : '▼') : '';
  }

  private load(module: string | undefined): void {
    this.loading.set(true);
    this.api.tables({ module }).subscribe({
      next: (t) => {
        this.tables.set(t);
        this.error.set(null);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(errorMessage(err));
        this.loading.set(false);
      },
    });
  }
}
