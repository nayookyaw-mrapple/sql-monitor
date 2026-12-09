import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { ApiService, errorMessage } from '../../core/api.service';
import { ContextService } from '../../core/context.service';
import { AuditEvent, HistoryAppCounts, HistoryQuery, HistoryStatus, SampledActivity, SqlScope } from '../../models';
import { DateRange, RangeChange, resolveRange } from '../../shared/date-range';
import { AgoPipe, actionClass, duration } from '../../shared/format';
import { Breakdown, BreakdownItem } from '../../shared/breakdown';
import { Pager } from '../../shared/pager';
import { HistoryExport } from './history-export';
import { ExportInfo } from './history-export-files';
import { COPIED_FEEDBACK_MS, DEFAULT_PAGE_SIZE, DEFAULT_SAMPLER_INTERVAL_MS, PAGE_SIZES, RangeKey, SEARCH_DEBOUNCE_MS, SECOND_MS } from '../../constants';

export type HistoryKind = 'sampled' | 'audit';

type Selected = { kind: 'sampled'; row: SampledActivity } | { kind: 'audit'; row: AuditEvent };

/**
 * Saved activity history, two flavours sharing one layout:
 *  - sampled: what the server-side sampler saw in "Running now" (incomplete: fast statements are missed)
 *  - audit:   SQL Server Audit records (complete, once a DBA has set the audit up)
 */
@Component({
  selector: 'app-sql-history',
  imports: [DecimalPipe, AgoPipe, DateRange, Pager, HistoryExport, Breakdown],
  templateUrl: './sql-history.html',
  styleUrl: './sql-history.scss',
})
export class SqlHistory {
  protected readonly pageSizes = PAGE_SIZES.standard;
  private readonly api = inject(ApiService);
  protected readonly ctx = inject(ContextService);

  readonly kind = input.required<HistoryKind>();
  readonly scope = input.required<SqlScope>();

  protected readonly status = signal<HistoryStatus | null>(null);
  protected readonly sampled = signal<SampledActivity[]>([]);
  protected readonly audit = signal<AuditEvent[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly selected = signal<Selected | null>(null);
  protected readonly copied = signal(false);
  /** The guide panel (what the labels mean) is open. */
  protected readonly guide = signal(false);
  /** Set while the export dialog is open: the filters as they were when it was opened. */
  protected readonly exporting = signal<{ query: Omit<HistoryQuery, 'page' | 'pageSize'>; info: ExportInfo } | null>(null);

  protected readonly range = signal<RangeKey>('24h');
  protected readonly from = signal<string | null>(null);
  protected readonly to = signal<string | null>(null);
  protected readonly search = signal('');
  protected readonly action = signal('');
  protected readonly who = signal('');
  protected readonly whoType = signal<'' | 'agent' | 'user' | 'maui' | 'other'>('');
  /** Domain-user dropdown: '' = all, 'only:LOGIN' = just that login, 'not:LOGIN' = domain users except that login. */
  protected readonly loginChoice = signal('');
  protected readonly capture = signal<'' | 'running' | 'last'>('');
  protected readonly outcome = signal<'' | 'failed' | 'warning' | 'ok' | 'unknown'>('');
  protected readonly logins = signal<{ login: string; rows: number }[]>([]);
  /** App dropdown: '' = all, otherwise exactly that application. */
  protected readonly app = signal('');
  protected readonly apps = signal<{ app: string; rows: number }[]>([]);
  /** Rows per app under the current filters, for the cards above the list. */
  protected readonly appCounts = signal<HistoryAppCounts | null>(null);
  protected readonly appItems = computed<BreakdownItem[]>(() =>
    (this.appCounts()?.apps ?? []).map((a) => ({
      name: a.app,
      value: a.rows,
      note: a.times !== a.rows ? `seen ${a.times.toLocaleString()}×` : undefined,
      detail: [a.times !== a.rows ? `seen ${a.times.toLocaleString()} times` : '', a.lastSeen ? `last at ${a.lastSeen.slice(0, 19)}` : ''].filter(Boolean).join(', '),
    })),
  );
  private readonly loginFilter = computed(() => {
    const c = this.loginChoice();
    return { login: c.startsWith('only:') ? c.slice(5) : undefined, notLogin: c.startsWith('not:') ? c.slice(4) : undefined };
  });
  protected readonly page = signal(1);
  protected readonly pageSize = signal(DEFAULT_PAGE_SIZE);
  private readonly tick = signal(0);

  protected readonly actions = computed(() =>
    this.kind() === 'sampled'
      ? ['INSERT', 'UPDATE', 'DELETE', 'MERGE', 'SELECT', 'EXECUTE', 'TRUNCATE', 'DDL', 'OTHER']
      : ['INSERT', 'UPDATE', 'DELETE', 'EXECUTE'],
  );

  protected readonly fmt = duration;
  protected readonly actionClass = actionClass;

  /** Colour of a Result label. */
  protected outcomeClass(outcome: SampledActivity['outcome']): string {
    return { running: 'sev-info', ok: 'sev-ok', failed: 'sev-error', warning: 'sev-warning', unknown: 'sev-off' }[outcome] ?? 'sev-off';
  }

  private requestId = 0;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private whoTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // A different log, database or scope starts again from page 1.
    effect(() => {
      this.kind();
      this.scope();
      this.ctx.key();
      untracked(() => {
        this.page.set(1);
        this.action.set('');
        this.loginChoice.set('');
        this.app.set('');
        this.selected.set(null);
        this.sampled.set([]);
        this.audit.set([]);
        this.total.set(0);
        this.appCounts.set(null);
      });
    });
    effect(() => {
      const kind = this.kind();
      const query = {
        scope: this.scope(),
        ...resolveRange(this.range(), this.from(), this.to()),
        action: this.action() || undefined,
        search: this.search().trim() || undefined,
        who: this.who().trim() || undefined,
        whoType: this.whoType() || undefined,
        ...this.loginFilter(),
        app: this.app() || undefined,
        capture: this.capture() || undefined,
        outcome: (this.kind() === 'sampled' && this.outcome()) || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
      };
      this.ctx.key();
      this.tick();
      if (!this.ctx.ready()) return;
      untracked(() => this.load(kind, query));
    });
  }

  private load(kind: HistoryKind, query: Parameters<ApiService['historySampled']>[0]): void {
    const id = ++this.requestId;
    this.loading.set(true);
    this.api.historyStatus().subscribe({ next: (s) => id === this.requestId && this.status.set(s), error: () => undefined });
    this.api.historyLogins(kind, query.scope).subscribe({ next: (r) => id === this.requestId && this.logins.set(r.logins), error: () => undefined });
    this.api.historyApps(kind, query.scope).subscribe({ next: (r) => id === this.requestId && this.apps.set(r.apps), error: () => undefined });
    const { page: _page, pageSize: _pageSize, ...filters } = query;
    this.api.historyAppCounts(kind, filters).subscribe({
      next: (r) => {
        if (id !== this.requestId) return;
        this.appCounts.set(r);
      },
      error: () => undefined,
    });
    const done = (total: number) => {
      this.total.set(total);
      this.error.set(null);
      this.loading.set(false);
    };
    const fail = (err: unknown) => {
      if (id !== this.requestId) return;
      this.error.set(errorMessage(err));
      this.loading.set(false);
    };
    if (kind === 'sampled') {
      this.api.historySampled(query).subscribe({
        next: (r) => {
          if (id !== this.requestId) return;
          this.sampled.set(r.rows);
          done(r.total);
        },
        error: fail,
      });
    } else {
      this.api.historyAudit(query).subscribe({
        next: (r) => {
          if (id !== this.requestId) return;
          this.audit.set(r.rows);
          done(r.total);
        },
        error: fail,
      });
    }
  }

  /** Open the export dialog for exactly what the table is showing (all pages). */
  openExport(): void {
    const range = resolveRange(this.range(), this.from(), this.to());
    const query = {
      scope: this.scope(),
      ...range,
      action: this.action() || undefined,
      search: this.search().trim() || undefined,
      who: this.who().trim() || undefined,
      whoType: this.whoType() || undefined,
      ...this.loginFilter(),
      app: this.app() || undefined,
      capture: this.capture() || undefined,
        outcome: (this.kind() === 'sampled' && this.outcome()) || undefined,
    };
    const target = this.ctx.target();
    const server = target?.server ?? '';
    const sampled = this.kind() === 'sampled';
    const clock = (v?: string) => v?.replace('T', ' ');
    const period = !range.from && !range.to ? 'All time' : `${clock(range.from) ?? 'the beginning'} to ${clock(range.to) ?? 'now'}`;
    const loginTypes = { agent: 'Agent jobs', user: 'Users (domain logins)', maui: 'MAUI (Core Microsoft SqlClient)', other: 'Other logins' };
    const details: [string, string][] = [
      ['Server', server],
      ['Database', this.scope() === 'server' ? 'All databases' : (target?.database ?? '')],
      ['Period', period],
    ];
    if (query.action) details.push(['Action', query.action]);
    if (query.search) details.push(['Search', query.search]);
    if (query.who) details.push(['Who contains', query.who]);
    if (query.whoType) details.push(['Login type', loginTypes[query.whoType]]);
    if (query.login) details.push(['Login', query.login]);
    if (query.notLogin) details.push(['Excluding login', query.notLogin]);
    if (query.app) details.push(['App', query.app]);
    if (query.capture) details.push(['Captured', query.capture === 'last' ? 'After it finished' : 'While running']);
    if (query.outcome) details.push(['Result', { failed: 'Failed', warning: 'Retried / cancelled', ok: 'Job step succeeded', unknown: 'Running / not recorded' }[query.outcome]]);
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
    const seconds = (this.status()?.sampler.intervalMs ?? DEFAULT_SAMPLER_INTERVAL_MS) / SECOND_MS;
    this.exporting.set({
      query,
      info: {
        title: `${sampled ? 'SQL activity history (sampled)' : 'SQL audit history'} — ${server}`,
        details,
        note: sampled
          ? `Sampled, not complete: the server looks at what is running every ${seconds} s, so statements that finish faster are usually missing. Table names are a best-effort text match.`
          : 'From SQL Server Audit: every INSERT / UPDATE / DELETE / EXECUTE on the audited databases.',
        fileBase: `sql-monitor-${sampled ? 'history-sampled' : 'audit-history'}-${server}-${stamp}`.replace(/[^\w.-]+/g, '_'),
      },
    });
  }

  /** Click on an app card: show only that app, or everything again when it is already picked. */
  toggleApp(app: string): void {
    this.app.set(this.app().toLowerCase() === app.toLowerCase() ? '' : app);
    this.page.set(1);
  }

  reload(): void {
    this.tick.update((n) => n + 1);
  }

  setRange(c: RangeChange): void {
    this.range.set(c.range);
    this.from.set(c.from);
    this.to.set(c.to);
    this.page.set(1);
  }

  onSearch(v: string): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.search.set(v);
      this.page.set(1);
    }, SEARCH_DEBOUNCE_MS);
  }

  /** "Except X" only makes sense among the domain users, so it also switches the login type to Users. */
  setLoginChoice(v: string): void {
    this.loginChoice.set(v);
    if (v.startsWith('not:')) this.whoType.set('user');
    else if (v.startsWith('only:') && this.whoType() !== 'user') this.whoType.set('');
    this.page.set(1);
  }

  onWho(v: string): void {
    if (this.whoTimer) clearTimeout(this.whoTimer);
    this.whoTimer = setTimeout(() => {
      this.who.set(v);
      this.page.set(1);
    }, SEARCH_DEBOUNCE_MS);
  }

  objectLabel(r: AuditEvent): string {
    return [r.schemaName, r.objectName].filter(Boolean).join('.') || '—';
  }

  /** Host, IP and application of an audit record (only recorded by newer SQL Server versions). */
  auditFrom(r: AuditEvent): string {
    return [r.hostName, r.clientIp && r.clientIp !== r.hostName ? r.clientIp : null, r.programName].filter(Boolean).join(' · ');
  }

  oneLine(s: string | null | undefined): string {
    return (s ?? '').replace(/\s+/g, ' ').trim();
  }

  async copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), COPIED_FEEDBACK_MS);
    } catch {
      /* clipboard blocked */
    }
  }
}
