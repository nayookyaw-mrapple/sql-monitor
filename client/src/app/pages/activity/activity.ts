import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/api.service';
import { ActivityEvent, MonitorStatus } from '../../models';
import { AgoPipe } from '../../shared/format';
import { AutoRefresh } from '../../shared/auto-refresh';
import { Pager } from '../../shared/pager';
import { DEFAULT_PAGE_SIZE, PAGE_REFRESH, PAGE_SIZES } from '../../constants';

@Component({
  selector: 'app-activity',
  imports: [RouterLink, DecimalPipe, AgoPipe, Pager, AutoRefresh],
  templateUrl: './activity.html',
  styleUrl: './activity.scss',
})
export class Activity {
  protected readonly autoRefresh = PAGE_REFRESH.activity;
  protected readonly pageSizes = PAGE_SIZES.standard;
  private readonly api = inject(ApiService);
  protected readonly events = signal<ActivityEvent[]>([]);
  protected readonly monitor = signal<MonitorStatus | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly updatedAt = signal<Date | null>(null);
  protected readonly loading = signal(false);
  protected readonly filter = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(DEFAULT_PAGE_SIZE);

  protected readonly filtered = computed(() => {
    const f = this.filter().trim().toLowerCase();
    return f ? this.events().filter((e) => e.table.toLowerCase().includes(f)) : this.events();
  });
  protected readonly pageRows = computed(() => {
    const start = (this.page() - 1) * this.pageSize();
    return this.filtered().slice(start, start + this.pageSize());
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.api.activity(1000).subscribe({
      next: (a) => {
        this.events.set(a.events);
        this.monitor.set(a.monitor);
        this.error.set(null);
        this.loading.set(false);
        this.updatedAt.set(new Date());
      },
      error: (err) => {
        this.error.set(errorMessage(err));
        this.loading.set(false);
        this.updatedAt.set(new Date());
      },
    });
  }
}
