import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { ApiService, errorMessage } from '../../core/api.service';
import { LoginFailureEvent, LoginFailureGroup, LoginFailures } from '../../models';
import { AutoRefresh } from '../../shared/auto-refresh';
import { AgoPipe } from '../../shared/format';
import { Breakdown, BreakdownItem } from '../../shared/breakdown';
import { Pager } from '../../shared/pager';
import { ExportData, HistoryExport } from '../sql-activity/history-export';
import { ExportInfo } from '../sql-activity/history-export-files';
import { CAUSES_EXCEL, CAUSES_PDF, LOG_EXCEL, LOG_PDF } from './login-failures-export';
import { BRAND_THEME, DEFAULT_PAGE_SIZE, NO_LOGIN_NAME, LOGIN_FAILURE_DAY_CHOICES, LOGIN_FAILURE_DEFAULT_DAYS, PAGE_REFRESH, PAGE_SIZES, STORAGE_KEYS } from '../../constants';

type Tab = 'causes' | 'log';

/** A failed login whose line names no login still needs a name to be counted under. */
const loginName = (login: string | null) => login ?? NO_LOGIN_NAME;

@Component({
  selector: 'app-login-failures',
  imports: [DecimalPipe, AgoPipe, AutoRefresh, Pager, HistoryExport, Breakdown],
  templateUrl: './login-failures.html',
  styleUrl: './login-failures.scss',
})
export class LoginFailuresPage {
  protected readonly autoRefresh = PAGE_REFRESH.loginFailures;
  protected readonly pageSizes = PAGE_SIZES.standard;
  private readonly api = inject(ApiService);

  protected readonly dayChoices = LOGIN_FAILURE_DAY_CHOICES;
  protected readonly data = signal<LoginFailures | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly updatedAt = signal<Date | null>(null);

  protected readonly days = signal(this.storedDays());
  protected readonly tab = signal<Tab>('causes');
  protected readonly server = signal('');
  protected readonly search = signal('');
  /** Picked in the By login charts: '' = every login, otherwise exactly that one. */
  protected readonly login = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(DEFAULT_PAGE_SIZE);
  /** Set while the export dialog is open: the rows and filters as they were when it was opened. */
  protected readonly exporting = signal<{ data: ExportData; info: ExportInfo } | null>(null);

  protected readonly rangeLabel = computed(() => LOGIN_FAILURE_DAY_CHOICES.find((c) => c.days === this.days())?.label ?? `${this.days()} days`);
  protected readonly unavailable = computed(() => (this.data()?.servers ?? []).filter((s) => !s.available));
  protected readonly latest = computed(() => this.data()?.groups[0] ?? null);
  protected readonly logins = computed(() => [...new Set((this.data()?.groups ?? []).map((g) => g.login ?? '(not given)'))].sort());

  /** The causes under the server and search filters, before a login is picked: what the By login charts count. */
  private readonly searched = computed(() => {
    const f = this.search().trim().toLowerCase();
    const server = this.server();
    return (this.data()?.groups ?? []).filter(
      (g) =>
        (!server || g.server === server) &&
        (!f || [g.login, g.clientIp, g.clientHost, g.database, g.reason, g.cause, g.title].some((v) => v?.toLowerCase().includes(f))),
    );
  });

  protected readonly groups = computed(() => {
    const login = this.login().toLowerCase();
    return login ? this.searched().filter((g) => loginName(g.login).toLowerCase() === login) : this.searched();
  });

  /** Failed logins per login, most first. */
  protected readonly byLogin = computed<BreakdownItem[]>(() => {
    const counts = new Map<string, { name: string; value: number; servers: Set<string>; last: string }>();
    for (const g of this.searched()) {
      const name = loginName(g.login);
      const entry = counts.get(name.toLowerCase()) ?? { name, value: 0, servers: new Set<string>(), last: '' };
      entry.value += g.count;
      entry.servers.add(g.server);
      if (g.lastAt > entry.last) entry.last = g.lastAt;
      counts.set(name.toLowerCase(), entry);
    }
    return [...counts.values()]
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
      .map((e) => ({ name: e.name, value: e.value, note: e.servers.size === 1 ? [...e.servers][0] : `${e.servers.size} servers`, detail: `on ${[...e.servers].join(', ')}, last at ${e.last.slice(0, 19)}` }));
  });

  protected readonly events = computed(() => {
    const f = this.search().trim().toLowerCase();
    const server = this.server();
    const login = this.login().toLowerCase();
    return (this.data()?.events ?? []).filter(
      (e) => (!server || e.server === server) && (!login || loginName(e.login).toLowerCase() === login) && (!f || [e.login, e.clientIp, e.clientHost, e.text].some((v) => v?.toLowerCase().includes(f))),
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
    if (this.login()) details.push(['Login', this.login()]);
    details.push(['Failed logins in the period', data.total.toLocaleString()]);
    const notes = ['Read from each SQL Server\'s error log (lines containing "Login failed").'];
    const filtered = !!this.server() || !!this.search().trim() || !!this.login();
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

  /** Click in the By login charts: show only that login, or everyone again when it is already picked. */
  toggleLogin(name: string): void {
    this.login.set(this.login().toLowerCase() === name.toLowerCase() ? '' : name);
    this.page.set(1);
  }

  setDays(days: number): void {
    if (days === this.days()) return;
    this.days.set(days);
    this.page.set(1);
    this.data.set(null);
    try {
      localStorage.setItem(STORAGE_KEYS.loginFailureDays, String(days));
    } catch {
      /* storage unavailable */
    }
    this.load();
  }

  /** Opens the log lines of one cause: same server, searched by its login (or client when the login is not given). */
  showLog(g: LoginFailureGroup): void {
    this.login.set('');
    this.server.set(g.server);
    this.search.set(g.login ?? g.clientIp ?? '');
    this.page.set(1);
    this.tab.set('log');
  }

  private storedDays(): number {
    try {
      const v = Number(localStorage.getItem(STORAGE_KEYS.loginFailureDays));
      return LOGIN_FAILURE_DAY_CHOICES.some((c) => c.days === v) ? v : LOGIN_FAILURE_DEFAULT_DAYS;
    } catch {
      return LOGIN_FAILURE_DEFAULT_DAYS;
    }
  }
}
