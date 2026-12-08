import { DecimalPipe } from '@angular/common';
import { Component, DestroyRef, HostListener, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, forkJoin, of } from 'rxjs';
import { ApiService } from '../core/api.service';
import { ContextService } from '../core/context.service';

type AlertKind = 'error' | 'login' | 'sql';

interface AlertItem {
  kind: AlertKind;
  /** "YYYY-MM-DD HH:mm:ss.SSS", the SQL Server's local time. */
  at: string;
  /** Where it came from: error source, server, or job. */
  origin: string;
  message: string;
}

interface KindCount {
  kind: AlertKind;
  label: string;
  /** What the count covers. */
  scope: string;
  count: number;
  /** The count is a lower bound (the server sends a limited list). */
  more: boolean;
  /** False when that source could not be read on the last check. */
  ok: boolean;
}

const POLL_MS = 5_000;
const PREVIEW = 30;
const MUTE_KEY = 'sqlmonitor.alerts.muted';
const KIND_LABEL: Record<AlertKind, string> = { error: 'Error', login: 'Login failure', sql: 'SQL failed' };

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** "YYYY-MM-DD HH:mm:ss" in local time, comparable as text with the times the server sends. */
function stamp(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Watches for errors that happen after the app was opened: every error source of the selected database, failed
 * logins on every server, and SQL that ended in a recorded failure on the selected server. Shows a count in the top
 * bar and opens a pop-up when new ones arrive.
 */
@Component({
  selector: 'app-error-alerts',
  imports: [DecimalPipe],
  template: `
    <button
      type="button"
      class="btn alert-btn"
      [class.has]="total() > 0"
      [class.unseen]="unseen() > 0"
      (click)="show()"
      [title]="'Errors since you opened SQL Monitor at ' + sinceClock()"
    >
      <svg class="alert-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2.5h-15L6 16z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></svg>
      <span>{{ total() | number }}{{ anyMore() ? '+' : '' }} new</span>
      @if (muted()) {
        <span class="muted small">(pop-up off)</span>
      }
    </button>

    @if (open()) {
      <div class="alert-backdrop" (click)="dismiss()"></div>
      <div class="alert-modal" role="dialog" aria-modal="true" aria-labelledby="alert-title">
        <div class="alert-head">
          <h2 id="alert-title">
            @if (total() === 0) {
              No new errors
            } @else {
              {{ total() | number }}{{ anyMore() ? '+' : '' }} new {{ total() === 1 ? 'error' : 'errors' }}
            }
          </h2>
          <button type="button" class="btn" (click)="dismiss()" aria-label="Close">✕</button>
        </div>
        <p class="muted">
          Since you opened SQL Monitor at {{ sinceClock() }}. Checked every 5 seconds{{ lastCheck() ? ', last at ' + lastCheck() : '' }}.
          @if (unseen() > 0) {
            <strong>{{ unseen() | number }} since you last looked.</strong>
          }
        </p>

        <div class="alert-kinds">
          @for (k of kinds(); track k.kind) {
            <button type="button" class="alert-kind" [class.zero]="k.count === 0" (click)="go(k.kind)" [title]="'Open ' + k.label">
              <span class="alert-kind-count">{{ k.count | number }}{{ k.more ? '+' : '' }}</span>
              <span class="alert-kind-label">{{ k.label }}</span>
              <span class="muted small">{{ k.ok ? k.scope : 'Could not be checked' }}</span>
            </button>
          }
        </div>

        @if (items().length) {
          <div class="alert-list">
            @for (i of items(); track $index) {
              <button type="button" class="alert-item" [class.fresh]="i.at > ackAt()" (click)="go(i.kind)">
                <span class="alert-time">{{ i.at.slice(11, 19) }}</span>
                <span class="sev" [class]="i.kind === 'login' ? 'sev-warning' : 'sev-error'">{{ kindLabel[i.kind] }}</span>
                <span class="alert-origin">{{ i.origin }}</span>
                <span class="alert-msg">{{ i.message }}</span>
              </button>
            }
          </div>
          @if (total() > items().length) {
            <p class="muted small">Showing the newest {{ items().length }}. Open a page above for all of them.</p>
          }
        } @else {
          <p class="alert-empty">Nothing has gone wrong since you started watching.</p>
        }

        <div class="alert-foot">
          <label class="alert-mute" title="Keep counting in the top bar, but do not open this pop-up by itself">
            <input type="checkbox" [checked]="muted()" (change)="setMuted($any($event.target).checked)" />
            Do not pop up, only count
          </label>
          <button type="button" class="btn" (click)="restart()" title="Forget these and count from now">Start again from now</button>
          <button type="button" class="btn primary" (click)="dismiss()">OK</button>
        </div>
      </div>
    }
  `,
})
export class ErrorAlerts {
  private readonly api = inject(ApiService);
  private readonly ctx = inject(ContextService);
  private readonly router = inject(Router);

  protected readonly kindLabel = KIND_LABEL;

  /** When watching started. */
  private readonly since = signal(new Date());
  protected readonly sinceClock = computed(() => stamp(this.since()).slice(11));
  protected readonly kinds = signal<KindCount[]>([]);
  protected readonly items = signal<AlertItem[]>([]);
  protected readonly total = computed(() => this.kinds().reduce((n, k) => n + k.count, 0));
  protected readonly anyMore = computed(() => this.kinds().some((k) => k.more));
  /** How many the user has already been shown. */
  private readonly seen = signal(0);
  protected readonly unseen = computed(() => Math.max(0, this.total() - this.seen()));
  /** Items newer than this are marked as new in the list. */
  protected readonly ackAt = signal(stamp(new Date()));
  protected readonly open = signal(false);
  protected readonly muted = signal(localStorage.getItem(MUTE_KEY) === '1');
  protected readonly lastCheck = signal('');

  /** The next result is a new starting point (database changed): count it, but do not pop up for it. */
  private quiet = false;
  private run = 0;
  private busy = false;

  constructor() {
    effect(() => {
      this.ctx.key();
      untracked(() => {
        this.quiet = true;
        this.poll();
      });
    });
    // A check that is still waiting for its answer is not doubled up.
    const timer = setInterval(() => {
      if (!this.busy) this.poll();
    }, POLL_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.open()) this.dismiss();
  }

  protected show(): void {
    this.open.set(true);
  }

  protected dismiss(): void {
    this.open.set(false);
    this.seen.set(this.total());
    this.ackAt.set(this.items()[0]?.at ?? this.ackAt());
  }

  protected restart(): void {
    this.since.set(new Date());
    this.ackAt.set(stamp(this.since()));
    this.kinds.set([]);
    this.items.set([]);
    this.seen.set(0);
    this.open.set(false);
    this.quiet = true;
    this.poll();
  }

  protected setMuted(on: boolean): void {
    this.muted.set(on);
    localStorage.setItem(MUTE_KEY, on ? '1' : '0');
  }

  /** Opens the page that lists that kind, filtered to "since you started" where the page can be. */
  protected go(kind: AlertKind): void {
    this.dismiss();
    if (kind === 'error') {
      const from = stamp(this.since()).slice(0, 16).replace(' ', 'T');
      void this.router.navigate(['/errors'], { queryParams: { range: 'custom', from, to: null, sev: 'error', source: null, tab: null, page: 1 } });
    } else if (kind === 'login') {
      void this.router.navigate(['/login-failures']);
    } else {
      void this.router.navigate(['/sql']);
    }
  }

  private poll(): void {
    if (!this.ctx.ready()) return;
    const run = ++this.run;
    this.busy = true;
    const since = stamp(this.since());
    const from = since.replace(' ', 'T');
    const server = this.ctx.target()?.server ?? 'this server';
    const database = this.ctx.target()?.database ?? 'this database';

    forkJoin({
      errors: this.api.errors({ page: 1, pageSize: PREVIEW, from, severity: 'error' }).pipe(catchError(() => of(null))),
      logins: this.api.loginFailures(1).pipe(catchError(() => of(null))),
      sql: this.api.historySampled({ scope: 'server', from, outcome: 'failed', page: 1, pageSize: PREVIEW }).pipe(catchError(() => of(null))),
    }).subscribe(({ errors, logins, sql }) => {
      // A newer check (database switched, or restarted) has replaced this one.
      if (run !== this.run) return;
      this.busy = false;
      if (since !== stamp(this.since())) return;

      const loginEvents = (logins?.events ?? []).filter((e) => e.at >= since);
      const kinds: KindCount[] = [
        { kind: 'error', label: 'Errors & failures', scope: `All error sources, ${database}`, count: errors?.total ?? 0, more: false, ok: !!errors },
        {
          kind: 'login',
          label: 'Login failures',
          scope: 'All servers',
          count: loginEvents.length,
          more: !!logins && logins.events.length >= logins.eventLimit && loginEvents.length === logins.events.length,
          ok: !!logins,
        },
        { kind: 'sql', label: 'SQL that failed', scope: `Job steps and deadlocks, ${server}`, count: sql?.total ?? 0, more: false, ok: !!sql },
      ];
      const items: AlertItem[] = [
        ...(errors?.rows ?? []).map((r) => ({
          kind: 'error' as const,
          at: r.at ?? '',
          origin: [r.sourceLabel, r.origin].filter(Boolean).join(' · '),
          message: [r.code, r.message].filter(Boolean).join(': '),
        })),
        ...loginEvents.slice(0, PREVIEW).map((e) => ({
          kind: 'login' as const,
          at: e.at,
          origin: [e.server, e.clientHost ?? e.clientIp].filter(Boolean).join(' · '),
          message: e.text,
        })),
        ...(sql?.rows ?? []).map((r) => ({
          kind: 'sql' as const,
          at: r.lastSeen,
          origin: [r.db, r.jobName ?? r.app ?? r.loginName].filter(Boolean).join(' · '),
          message: `${r.outcomeLabel}: ${r.procName ?? r.statement ?? r.action}`,
        })),
      ]
        .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
        .slice(0, PREVIEW);

      this.kinds.set(kinds);
      this.items.set(items);
      const now = new Date();
      this.lastCheck.set(stamp(now).slice(11));

      if (this.quiet) {
        this.quiet = false;
        if (!this.open()) this.seen.set(this.total());
        return;
      }
      // The count can fall (a database with fewer errors was chosen): never leave "seen" above it.
      if (this.seen() > this.total()) this.seen.set(this.total());
      if (this.unseen() > 0 && !this.muted()) this.open.set(true);
    });
  }
}
