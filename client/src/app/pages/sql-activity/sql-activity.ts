import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ApiService, errorMessage } from '../../core/api.service';
import { ContextService } from '../../core/context.service';
import { BlockingSession, Deadlock, LockRow, OpenTransaction, ProcStat, RunningRequest, SqlLive, SqlScope } from '../../models';
import { AutoRefresh } from '../../shared/auto-refresh';
import { AgoPipe, duration, parseDbDate } from '../../shared/format';
import { Pager } from '../../shared/pager';
import { SqlHistory } from './sql-history';
import { COPIED_FEEDBACK_MS, DEADLOCK_PAGE_SIZE, HOUR_MS, PAGE_REFRESH, PAGE_SIZES, STORAGE_KEYS } from '../../constants';

type Tab = 'running' | 'locks' | 'deadlocks' | 'procs' | 'history' | 'audit';

type Selected =
  | { kind: 'running'; row: RunningRequest }
  | { kind: 'blocker'; row: BlockingSession }
  | { kind: 'tx'; row: OpenTransaction }
  | { kind: 'deadlock'; row: Deadlock };

function bytes(n: number | null | undefined): string {
  if (!n) return '0';
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

@Component({
  selector: 'app-sql-activity',
  imports: [DecimalPipe, AgoPipe, AutoRefresh, Pager, SqlHistory],
  templateUrl: './sql-activity.html',
  styleUrl: './sql-activity.scss',
})
export class SqlActivity {
  protected readonly autoRefresh = PAGE_REFRESH.sqlActivity;
  protected readonly deadlockPageSizes = PAGE_SIZES.short;
  private readonly api = inject(ApiService);
  protected readonly ctx = inject(ContextService);

  protected readonly scope = signal<SqlScope>(this.readStored(STORAGE_KEYS.sqlScope) === 'server' ? 'server' : 'db');
  protected readonly tab = signal<Tab>((['running', 'locks', 'deadlocks', 'procs', 'history', 'audit'] as Tab[]).find((t) => t === this.readStored(STORAGE_KEYS.sqlTab)) ?? 'history');
  protected readonly background = signal(false);

  protected readonly live = signal<SqlLive | null>(null);
  protected readonly locks = signal<LockRow[]>([]);
  protected readonly locksLoading = signal(false);
  protected readonly deadlockRows = signal<Deadlock[]>([]);
  protected readonly deadlockOldest = signal<string | null>(null);
  protected readonly deadlocksLoaded = signal(false);
  protected readonly procs = signal<ProcStat[]>([]);
  protected readonly procsLoading = signal(false);
  protected readonly procSort = signal('total');
  protected readonly procFilter = signal('');
  protected readonly dlFilter = signal('');
  /** The deadlocks guide panel (what victim, winner and the columns mean) is open. */
  protected readonly dlGuide = signal(false);
  protected readonly dlPage = signal(1);
  protected readonly dlPageSize = signal(DEADLOCK_PAGE_SIZE);

  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly updatedAt = signal<Date | null>(null);
  protected readonly selected = signal<Selected | null>(null);
  protected readonly copied = signal(false);

  protected readonly fmt = duration;
  protected readonly bytes = bytes;

  protected readonly procCount = computed(() => (this.live()?.running ?? []).filter((r) => r.procName).length);
  protected readonly blocked = computed(() => (this.live()?.running ?? []).filter((r) => r.blockedBy));
  protected readonly blockedCount = computed(() => this.blocked().length);
  protected readonly maxBlockedWaitMs = computed(() => Math.max(0, ...this.blocked().map((r) => r.waitMs)));
  protected readonly longest = computed(() => {
    const rows = this.live()?.running ?? [];
    return rows.length ? rows.reduce((a, b) => (b.elapsedMs > a.elapsedMs ? b : a)) : null;
  });
  protected readonly oldestTx = computed(() => this.live()?.transactions?.[0] ?? null);
  protected readonly idleTxCount = computed(() => (this.live()?.transactions ?? []).filter((t) => this.isIdleTx(t)).length);

  /** Blockers that are not themselves waiting on someone else — the start of each chain. */
  protected readonly headBlockers = computed(() => (this.live()?.blockers ?? []).filter((b) => !b.blockedBy).sort((a, b) => b.blocking - a.blocking));

  protected readonly deadlocks7d = computed(() => this.countDeadlocksSince(7 * 24));
  protected readonly deadlocks24h = computed(() => this.countDeadlocksSince(24));
  protected readonly dlFiltered = computed(() => {
    const f = this.dlFilter().trim().toLowerCase();
    if (!f) return this.deadlockRows();
    return this.deadlockRows().filter((d) =>
      [d.objects, ...d.dbs, ...d.processes.flatMap((p) => [p.procName, p.loginName, p.hostName, p.programName, p.jobName, p.inputBuffer])]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(f)),
    );
  });
  protected readonly dlPageRows = computed(() => {
    const start = (this.dlPage() - 1) * this.dlPageSize();
    return this.dlFiltered().slice(start, start + this.dlPageSize());
  });
  protected readonly procsFiltered = computed(() => {
    const f = this.procFilter().trim().toLowerCase();
    return f ? this.procs().filter((p) => p.procName?.toLowerCase().includes(f)) : this.procs();
  });

  constructor() {
    effect(() => {
      this.ctx.key();
      this.scope();
      if (!this.ctx.ready()) return;
      untracked(() => {
        this.selected.set(null);
        this.live.set(null);
        this.locks.set([]);
        this.procs.set([]);
        this.deadlocksLoaded.set(false);
        this.load();
        this.loadDeadlocks(false);
      });
    });
  }

  setScope(s: SqlScope): void {
    this.scope.set(s);
    this.store(STORAGE_KEYS.sqlScope, s);
  }

  setTab(t: Tab): void {
    if (t === this.tab()) return;
    this.tab.set(t);
    this.store(STORAGE_KEYS.sqlTab, t);
    if (t === 'locks') this.loadLocks();
    if (t === 'procs' && !this.procs().length) this.loadProcs();
    if (t === 'deadlocks' && !this.deadlocksLoaded()) this.loadDeadlocks(false);
  }

  /** Live snapshot every time; plus whatever the open tab shows. */
  load(fromRefresh = false): void {
    this.loading.set(true);
    this.api.sqlLive(this.scope(), this.background()).subscribe({
      next: (r) => {
        this.live.set(r);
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
    if (this.tab() === 'locks') this.loadLocks();
    if (this.tab() === 'procs') this.loadProcs();
    if (fromRefresh && this.tab() === 'deadlocks') this.loadDeadlocks(false);
  }

  loadLocks(): void {
    this.locksLoading.set(true);
    this.api.sqlLocks(this.scope()).subscribe({
      next: (r) => {
        this.locks.set(r.rows);
        this.locksLoading.set(false);
      },
      error: (err) => {
        this.error.set(errorMessage(err));
        this.locksLoading.set(false);
      },
    });
  }

  loadProcs(): void {
    this.procsLoading.set(true);
    this.api.sqlProcedures(this.scope(), this.procSort()).subscribe({
      next: (r) => {
        this.procs.set(r.rows);
        this.procsLoading.set(false);
      },
      error: (err) => {
        this.error.set(errorMessage(err));
        this.procsLoading.set(false);
      },
    });
  }

  loadDeadlocks(refresh: boolean): void {
    this.api.sqlDeadlocks(this.scope(), refresh).subscribe({
      next: (r) => {
        this.deadlockRows.set(r.rows);
        this.deadlockOldest.set(r.oldest);
        this.deadlocksLoaded.set(true);
      },
      error: (err) => {
        this.error.set(`Deadlock history: ${errorMessage(err)}`);
        this.deadlocksLoaded.set(true);
      },
    });
  }

  /** Waiting sessions under a blocker, depth-first (a waiter can itself block others). */
  waitersOf(id: number, depth = 1, seen = new Set<number>()): { row: RunningRequest; depth: number }[] {
    const out: { row: RunningRequest; depth: number }[] = [];
    for (const r of this.blocked().filter((x) => x.blockedBy === id)) {
      if (seen.has(r.sessionId)) continue;
      seen.add(r.sessionId);
      out.push({ row: r, depth }, ...this.waitersOf(r.sessionId, depth + 1, seen));
    }
    return out;
  }

  isIdleTx(t: OpenTransaction): boolean {
    return t.status === 'sleeping' && t.openSeconds >= 30;
  }

  victims(d: Deadlock) {
    return d.processes.filter((p) => p.isVictim);
  }

  winners(d: Deadlock) {
    return d.processes.filter((p) => !p.isVictim);
  }

  procLabel(p: { procName: string | null; inputBuffer: string | null }): string {
    if (p.procName && p.procName !== 'adhoc' && p.procName !== 'unknown') return p.procName;
    return `Direct SQL: ${this.oneLine(p.inputBuffer).slice(0, 80)}`;
  }

  shortObjects(o: string | null): string {
    return (o ?? '—')
      .split(', ')
      .map((x) => x.split('.').slice(-1)[0])
      .join(', ');
  }

  oneLine(s: string | null | undefined): string {
    return (s ?? '').replace(/\s+/g, ' ').trim();
  }

  lockModeHelp(mode: string): string {
    const m: Record<string, string> = {
      S: 'Shared (read)',
      X: 'Exclusive (write)',
      U: 'Update',
      IS: 'Intent shared',
      IX: 'Intent exclusive',
      SIX: 'Shared with intent exclusive',
      'Sch-S': 'Schema stability',
      'Sch-M': 'Schema modification',
      BU: 'Bulk update',
    };
    return m[mode] ?? mode;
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

  private countDeadlocksSince(hours: number): number {
    const since = Date.now() - hours * HOUR_MS;
    return this.deadlockRows().filter((d) => (parseDbDate(d.at)?.getTime() ?? 0) >= since).length;
  }

  private readStored(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private store(key: string, v: string): void {
    try {
      localStorage.setItem(key, v);
    } catch {
      /* storage unavailable */
    }
  }
}
