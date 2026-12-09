import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { ApiService, errorMessage } from '../../core/api.service';
import { LoginFailureEvent, LoginFailureGroup, LoginFailures } from '../../models';
import { AutoRefresh } from '../../shared/auto-refresh';
import { AgoPipe } from '../../shared/format';
import { Pager } from '../../shared/pager';
import { ExportData, HistoryExport } from '../sql-activity/history-export';
import { BRAND_THEME, ExportInfo } from '../sql-activity/history-export-files';
import { CAUSES_EXCEL, CAUSES_PDF, LOG_EXCEL, LOG_PDF } from './login-failures-export';

type Tab = 'causes' | 'log';

const DAYS_KEY = 'nay-monitor.login-failures.days';
const DAY_CHOICES = [
  { days: 1, label: '24 h' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
];

@Component({
  selector: 'app-login-failures',
  imports: [DecimalPipe, AgoPipe, AutoRefresh, Pager, HistoryExport],
  template: `
    <div class="page-head">
      <div>
        <h1>Login failures</h1>
        <p class="muted">
          Connections that SQL Server refused, on <strong>every server in DB_SERVERS</strong>, read from each server's own error log. Each one
          comes with the likely cause. Nothing is changed.
        </p>
      </div>
      <div class="toolbar">
        <app-auto-refresh storageKey="login-failures" [defaultMs]="60000" [lastUpdated]="updatedAt()" [loading]="loading()" (refresh)="load(true)" />
      </div>
    </div>

    @if (error(); as e) {
      <div class="banner error">{{ e }}</div>
    }
    @for (s of unavailable(); track s.server) {
      <div class="banner warn small">
        <strong>{{ s.server }}</strong> could not be read, so its failed logins are missing here: {{ s.reason }}
      </div>
    }

    <div class="stats">
      <div class="stat">
        <div class="stat-label">Failed logins</div>
        <div class="stat-value">{{ data() ? (data()!.total | number) : '—' }}</div>
        <div class="stat-foot">in the last {{ rangeLabel() }}</div>
      </div>
      <div class="stat">
        <div class="stat-label">Different causes</div>
        <div class="stat-value">{{ data() ? (data()!.groups.length | number) : '—' }}</div>
        <div class="stat-foot">server, login, reason and client</div>
      </div>
      <div class="stat">
        <div class="stat-label">Logins affected</div>
        <div class="stat-value">{{ data() ? logins().length : '—' }}</div>
        <div class="stat-foot ellipsis" [title]="logins().join(', ')">{{ logins().slice(0, 4).join(', ') || 'none' }}</div>
      </div>
      <div class="stat">
        <div class="stat-label">Latest failure</div>
        <div class="stat-value">{{ latest() ? (latest()!.lastAt | ago) : '—' }}</div>
        <div class="stat-foot ellipsis">{{ latest() ? (latest()!.login ?? 'unknown login') + ' on ' + latest()!.server : 'none in this period' }}</div>
      </div>
    </div>

    <div class="sub-toolbar">
      <div class="seg" role="group" aria-label="Period">
        @for (c of dayChoices; track c.days) {
          <button type="button" [class.active]="days() === c.days" (click)="setDays(c.days)">{{ c.label }}</button>
        }
      </div>
      <select [value]="server()" (change)="server.set($any($event.target).value); page.set(1)" aria-label="Server">
        <option value="">All servers</option>
        @for (s of data()?.servers ?? []; track s.server) {
          <option [value]="s.server" [selected]="server() === s.server">{{ s.server }} ({{ s.failures | number }})</option>
        }
      </select>
      <input
        type="search"
        placeholder="Search login, client, database, message…"
        [value]="search()"
        (input)="search.set($any($event.target).value); page.set(1)"
        style="flex: 1; max-width: 420px"
      />
      <button
        type="button"
        class="btn"
        (click)="openExport()"
        [disabled]="exportCount() === 0"
        title="Export what this tab shows, with the server and search filters, to Excel or PDF, with a preview first"
      >Export…</button>
    </div>

    <div class="tabs">
      <button type="button" [class.active]="tab() === 'causes'" (click)="tab.set('causes')">By cause ({{ groups().length | number }})</button>
      <button type="button" [class.active]="tab() === 'log'" (click)="tab.set('log'); page.set(1)">Log lines ({{ events().length | number }})</button>
    </div>

    @if (tab() === 'causes') {
      <section class="card flush">
        <div class="table-wrap" [class.dim]="loading() && !data()">
          <table class="grid sql-grid usage-grid">
            <thead>
              <tr>
                <th>Last seen</th>
                <th>Server</th>
                <th>Login</th>
                <th>Client</th>
                <th>What SQL Server said</th>
                <th>Likely cause and what to check</th>
                <th class="num">Times</th>
              </tr>
            </thead>
            <tbody>
              @for (g of groups(); track $index) {
                <tr class="plain">
                  <td class="nowrap" [title]="g.lastAt">
                    {{ g.lastAt.slice(0, 19) }}
                    <div class="muted small">{{ g.lastAt | ago }}</div>
                  </td>
                  <td class="nowrap">{{ g.server }}</td>
                  <td class="mono small">{{ g.login ?? '(not given)' }}</td>
                  <td class="nowrap">
                    {{ g.clientHost ?? g.clientIp ?? '—' }}
                    @if (g.clientHost) {
                      <div class="muted small">{{ g.clientIp }}</div>
                    }
                  </td>
                  <td class="lf-reason">
                    <span class="sev sev-error">{{ g.title }}</span>
                    <div class="small">{{ g.reason }}</div>
                  </td>
                  <td class="lf-cause">
                    <div>
                      <strong>{{ g.cause }}</strong>
                    </div>
                    <div class="muted small">{{ g.check }}</div>
                  </td>
                  <td class="num">
                    {{ g.count | number }}
                    <div class="muted small nowrap">since {{ g.firstAt.slice(0, 16) }}</div>
                    <button type="button" class="btn small" (click)="showLog(g)">Log lines</button>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="7" class="empty">{{ data() ? 'No failed login in this period.' : 'Reading the error logs…' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    } @else {
      @if (data() && data()!.total > data()!.eventLimit) {
        <div class="banner warn small">
          Only the newest {{ data()!.eventLimit | number }} of {{ data()!.total | number }} lines are listed here. "By cause" counts all of them.
        </div>
      }
      <section class="card flush">
        <div class="table-wrap" [class.dim]="loading() && !data()">
          <table class="grid sql-grid usage-grid">
            <thead>
              <tr>
                <th>When</th>
                <th>Server</th>
                <th>Login</th>
                <th>Client</th>
                <th>Error log line</th>
              </tr>
            </thead>
            <tbody>
              @for (e of pageRows(); track $index) {
                <tr class="plain">
                  <td class="nowrap">{{ e.at.slice(0, 23) }}</td>
                  <td class="nowrap">{{ e.server }}</td>
                  <td class="mono small">{{ e.login ?? '(not given)' }}</td>
                  <td class="nowrap">{{ e.clientHost ?? e.clientIp ?? '—' }}</td>
                  <td class="small">{{ e.text }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="5" class="empty">{{ data() ? 'No log line matches.' : 'Reading the error logs…' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <app-pager
          [page]="page()"
          [pageSize]="pageSize()"
          [total]="events().length"
          [sizes]="[25, 50, 100, 200]"
          (pageChange)="page.set($event)"
          (pageSizeChange)="pageSize.set($event); page.set(1)"
        />
      </section>
    }

    <p class="muted small">
      <strong>Where this comes from.</strong> SQL Server writes every failed login to its error log with the reason and the client address.
      This page searches those logs for "Login failed". The same failure reaches the application as a shorter message, such as "Cannot open
      database requested by the login", so match it here by login and time. <strong>How far back:</strong>
      @for (s of data()?.servers ?? []; track s.server) {
        {{ s.server }} keeps {{ s.files }} log file(s){{ s.oldestFileAt ? ', the oldest last written ' + s.oldestFileAt.slice(0, 16) : '' }}{{ $last ? '.' : ';' }}
      }
      <strong>Client</strong> is the address in the log line; a host name is shown when that address has open connections reporting one name.
      <strong>Not covered:</strong> connections that never reached SQL Server (wrong server name, firewall, network), and failures on servers
      that are not in DB_SERVERS.
    </p>

    @if (exporting(); as x) {
      <app-history-export [data]="x.data" [info]="x.info" (closed)="exporting.set(null)" />
    }
  `,
  styles: `
    .lf-reason {
      min-width: 240px;
      max-width: 380px;
    }
    .lf-cause {
      min-width: 300px;
      max-width: 520px;
    }
    .lf-reason .sev {
      margin-bottom: 3px;
    }
    td .btn.small {
      margin-top: 4px;
    }
  `,
})
export class LoginFailuresPage {
  private readonly api = inject(ApiService);

  protected readonly dayChoices = DAY_CHOICES;
  protected readonly data = signal<LoginFailures | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly updatedAt = signal<Date | null>(null);

  protected readonly days = signal(this.storedDays());
  protected readonly tab = signal<Tab>('causes');
  protected readonly server = signal('');
  protected readonly search = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(50);
  /** Set while the export dialog is open: the rows and filters as they were when it was opened. */
  protected readonly exporting = signal<{ data: ExportData; info: ExportInfo } | null>(null);

  protected readonly rangeLabel = computed(() => DAY_CHOICES.find((c) => c.days === this.days())?.label ?? `${this.days()} days`);
  protected readonly unavailable = computed(() => (this.data()?.servers ?? []).filter((s) => !s.available));
  protected readonly latest = computed(() => this.data()?.groups[0] ?? null);
  protected readonly logins = computed(() => [...new Set((this.data()?.groups ?? []).map((g) => g.login ?? '(not given)'))].sort());

  protected readonly groups = computed(() => {
    const f = this.search().trim().toLowerCase();
    const server = this.server();
    return (this.data()?.groups ?? []).filter(
      (g) =>
        (!server || g.server === server) &&
        (!f || [g.login, g.clientIp, g.clientHost, g.database, g.reason, g.cause, g.title].some((v) => v?.toLowerCase().includes(f))),
    );
  });

  protected readonly events = computed(() => {
    const f = this.search().trim().toLowerCase();
    const server = this.server();
    return (this.data()?.events ?? []).filter(
      (e) => (!server || e.server === server) && (!f || [e.login, e.clientIp, e.clientHost, e.text].some((v) => v?.toLowerCase().includes(f))),
    );
  });

  protected readonly pageRows = computed<LoginFailureEvent[]>(() => {
    const start = (this.page() - 1) * this.pageSize();
    return this.events().slice(start, start + this.pageSize());
  });

  /** Rows the open tab would export. */
  protected readonly exportCount = computed(() => (this.tab() === 'causes' ? this.groups().length : this.events().length));

  constructor() {
    this.load();
  }

  /** Opens the export dialog for the open tab, as filtered. Log lines are all pages, up to the limit the server sends. */
  openExport(): void {
    const data = this.data();
    if (!data) return;
    const causes = this.tab() === 'causes';
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
    const details: [string, string][] = [
      ['Period', `Last ${this.rangeLabel()} (from ${data.from.slice(0, 16)})`],
      ['Servers', this.server() || data.servers.map((s) => s.server).join(', ')],
    ];
    if (this.search().trim()) details.push(['Search', this.search().trim()]);
    details.push(['Failed logins in the period', data.total.toLocaleString()]);
    const notes = ['Read from each SQL Server\'s error log (lines containing "Login failed").'];
    const filtered = !!this.server() || !!this.search().trim();
    // The server sends only the newest log lines: say so when the list is cut short.
    const cut = !causes && data.total > data.eventLimit;
    if (cut) notes.push(`Only the newest ${data.eventLimit} log lines are listed; "By cause" counts all of them.`);
    for (const s of this.unavailable()) notes.push(`${s.server} could not be read, so its failed logins are missing.`);
    this.exporting.set({
      data: {
        rows: causes ? this.groups() : this.events(),
        total: cut && !filtered ? data.total : this.exportCount(),
        excel: (causes ? CAUSES_EXCEL : LOG_EXCEL) as ExportData['excel'],
        pdf: (causes ? CAUSES_PDF : LOG_PDF) as ExportData['pdf'],
        pdfNote: causes
          ? 'The PDF is a landscape A4 summary in the same colours as this page. Excel has the same rows with more columns.'
          : 'The PDF is a landscape A4 list in the same colours as this page.',
      },
      info: {
        title: causes ? 'Login failures by cause' : 'Login failures: error log lines',
        details,
        note: notes.join(' '),
        fileBase: `sql-monitor-login-failures-${causes ? 'by-cause' : 'log-lines'}-${stamp}`,
        sheet: causes ? 'By cause' : 'Log lines',
        theme: BRAND_THEME,
      },
    });
  }

  load(refresh = false): void {
    this.loading.set(true);
    this.api.loginFailures(this.days(), refresh).subscribe({
      next: (r) => {
        this.data.set(r);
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

  setDays(days: number): void {
    if (days === this.days()) return;
    this.days.set(days);
    this.page.set(1);
    this.data.set(null);
    try {
      localStorage.setItem(DAYS_KEY, String(days));
    } catch {
      /* storage unavailable */
    }
    this.load();
  }

  /** Opens the log lines of one cause: same server, searched by its login (or client when the login is not given). */
  showLog(g: LoginFailureGroup): void {
    this.server.set(g.server);
    this.search.set(g.login ?? g.clientIp ?? '');
    this.page.set(1);
    this.tab.set('log');
  }

  private storedDays(): number {
    try {
      const v = Number(localStorage.getItem(DAYS_KEY));
      return DAY_CHOICES.some((c) => c.days === v) ? v : 7;
    } catch {
      return 7;
    }
  }
}
