/** SQL activity page: running now, blocking, locks, deadlocks and procedure statistics. Shapes of the JSON the API sends and accepts. */

export type SqlScope = 'db' | 'server';

export interface RunningRequest {
  sessionId: number;
  db: string | null;
  status: string;
  command: string;
  procName: string | null;
  statement: string | null;
  batchText: string | null;
  startTime: string;
  elapsedMs: number;
  cpuMs: number;
  logicalReads: number;
  reads: number;
  writes: number;
  rowsAffected: number;
  waitType: string | null;
  waitMs: number;
  waitResource: string | null;
  lastWaitType: string | null;
  blockedBy: number | null;
  openTransactions: number;
  percentComplete: number;
  isolation: string;
  loginName: string;
  hostName: string | null;
  programName: string | null;
  jobName: string | null;
}

export interface BlockingSession {
  sessionId: number;
  status: string;
  db: string | null;
  loginName: string;
  hostName: string | null;
  programName: string | null;
  jobName: string | null;
  openTransactions: number;
  lastRequestStart: string | null;
  lastRequestEnd: string | null;
  blocking: number;
  blockedBy: number | null;
  lastSql: string | null;
}

export interface OpenTransaction {
  sessionId: number;
  status: string;
  db: string | null;
  transactionName: string | null;
  beganAt: string;
  openSeconds: number;
  logBytes: number;
  locks: number;
  loginName: string;
  hostName: string | null;
  programName: string | null;
  jobName: string | null;
  lastRequestEnd: string | null;
  lastSql: string | null;
}

export interface SqlLive {
  scope: SqlScope;
  server: { server: string; version: string; startedAt: string };
  at: string;
  running: RunningRequest[];
  blockers: BlockingSession[];
  transactions: OpenTransaction[];
}

export interface LockRow {
  sessionId: number;
  db: string | null;
  resourceType: string;
  mode: string;
  status: 'GRANT' | 'WAIT' | 'CONVERT';
  locks: number;
  objectName: string | null;
  loginName: string;
  programName: string | null;
  jobName: string | null;
  sessionStatus: string;
}

export interface DeadlockProcess {
  sessionId: number;
  isVictim: boolean;
  db: string | null;
  loginName: string | null;
  hostName: string | null;
  programName: string | null;
  jobName: string | null;
  lockMode: string | null;
  waitResource: string | null;
  waitMs: number | null;
  isolation: string | null;
  procName: string | null;
  lineNumber: number | null;
  inputBuffer: string | null;
}

export interface Deadlock {
  id: string;
  at: string;
  objects: string | null;
  dbs: string[];
  processes: DeadlockProcess[];
}

export interface ProcStat {
  db: string;
  procName: string;
  type: string;
  cachedAt: string;
  lastRun: string;
  executions: number;
  totalMs: number;
  avgMs: number;
  maxMs: number;
  lastMs: number;
  avgCpuMs: number;
  avgReads: number;
  avgWrites: number;
}

/** A stored procedure with when it was last used and by whom. */
export interface ProcUsage {
  procName: string;
  modifiedAt: string | null;
  /** The later of lastRun and lastSeen; null when neither is known. */
  lastUsed: string | null;
  /** SQL Server's own last execution time (while the plan stays cached). */
  lastRun: string | null;
  executions: number | null;
  cachedAt: string | null;
  /** Last time the activity history saw it running. */
  lastSeen: string | null;
  lastLogin: string | null;
  lastHost: string | null;
  lastApp: string | null;
  lastJob: string | null;
  /** Times seen in the activity history, and by how many different logins. */
  seen: number;
  logins: number;
}

export interface ProcUsageResult {
  database: string;
  server: string;
  /** The activity history is recording this server. */
  historyOn: boolean;
  /** Days the activity history is kept before rows are deleted. */
  retentionDays: number;
  /** When the oldest row still kept for this server was saved. */
  historySince: string | null;
  /** When SQL Server last started (its own last-run times start again from here). */
  serverStart: string | null;
  rows: ProcUsage[];
}
