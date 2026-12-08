export type RlsKind = 'none' | 'site' | 'season' | 'season_site' | 'other';

export interface Site {
  siteId: number;
  siteName: string;
  siteType: string | null;
}

export interface Season {
  season: number;
  description: string | null;
  isCurrent: boolean;
  isDefault: boolean;
}

export interface DataContext {
  siteId: number;
  season: number;
}

export interface ContextOptions {
  sites: Site[];
  seasons: Season[];
  defaults: DataContext;
  /** Number of History tables filtered by Site/Season (0 = Site/Season not used by this database). */
  rlsTables: number;
}

export interface TargetInfo {
  /** "server/database" lower-cased. */
  id: string;
  server: string;
  database: string;
  historyTables: number;
  isDefault: boolean;
}

export interface TargetsResponse {
  targets: TargetInfo[];
  servers: { server: string; ok: boolean; error: string | null; databases: number }[];
  default: string;
  active: string[];
}

export interface TableSummary {
  fullName: string;
  name: string;
  schema: string;
  module: string;
  displayName: string;
  rowCount: number;
  columnCount: number;
  sortColumn: string;
  hasAuditColumns: boolean;
  rls: RlsKind;
  isLarge: boolean;
  lastChange: string | null;
  lastChangeKnown: boolean;
}

export interface ColumnInfo {
  name: string;
  type: string;
  maxLength: number;
  nullable: boolean;
  isIdentity: boolean;
  sortable: boolean;
}

export interface TableDetail extends TableSummary {
  primaryKey: string[];
  actionColumn: string | null;
  userColumn: string | null;
  dateColumn: string | null;
  columns: ColumnInfo[];
}

export interface RowsPage {
  table: string;
  context: DataContext;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  totalIsEstimate: boolean;
  sort: string;
  dir: 'asc' | 'desc';
  elapsedMs: number;
  rows: Record<string, unknown>[];
}

export interface MonitorStatus {
  startedAt: string;
  lastPollAt: string | null;
  lastPollError: string | null;
  pollIntervalMs: number;
  lastChangeScanAt: string | null;
  lastChangeScanRunning: boolean;
  lastChangeScannedTables: number;
  lastChangeScanMaxRows: number;
  eventsRecorded: number;
}

export interface ModuleSummary {
  module: string;
  tables: number;
  rows: number;
}

export interface Summary {
  database: string;
  server: string;
  auth: 'sql' | 'windows';
  login: string;
  context: DataContext;
  tablePattern: string;
  tableCount: number;
  rlsTableCount: number;
  totalRows: number;
  largeTableCount: number;
  modules: ModuleSummary[];
  recentlyChangedTables: TableSummary[];
  /** Tables whose last change is longest ago, oldest first. */
  oldestChangedTables: TableSummary[];
  /** Tables with a known last change for this site and season. */
  changedTableCount: number;
  monitor: MonitorStatus;
}

export interface ActivityEvent {
  id: number;
  table: string;
  module: string;
  displayName: string;
  delta: number;
  rowCount: number;
  detectedAt: string;
}

export interface LatestChangeRow {
  table: string;
  module: string;
  displayName: string;
  changedAt: string | null;
  action: string | null;
  user: string | null;
  summary: Record<string, unknown>;
}

export interface RowsQuery {
  page: number;
  pageSize: number;
  sort?: string;
  dir?: 'asc' | 'desc';
  from?: string;
  to?: string;
  action?: string;
  user?: string;
  filterColumn?: string;
  filterValue?: string;
}

export const MODULE_NAMES: Record<string, string> = {
  cmr: 'Commercial Reports',
  cs: 'Coolstore',
  dash: 'Dashboards',
  edi: 'EDI',
  hq: 'Head Office',
  lab: 'Laboratory',
  lo: 'Logistics',
  ma: 'Packhouse (MA)',
  maui: 'MAUI',
  pk: 'Packing',
  pp: 'Production Planning',
  qa: 'Quality Assurance',
  scada: 'SCADA',
  sw: 'System / Shared',
  sys: 'System',
  vp: 'VP',
};

export type Severity = 'error' | 'warning' | 'info';

export interface ErrorSourceStatus {
  id: string;
  label: string;
  category: string;
  description: string;
  tableName: string;
  historyTable: string | null;
  rls: 'none' | 'season' | 'season_site' | 'server';
  available: boolean;
  unavailableReason: string | null;
  total: number;
  last24h: number;
  last7d: number;
  lastAt: string | null;
}

export interface ErrorRow {
  source: string;
  sourceLabel: string;
  category: string;
  id: unknown;
  at: string | null;
  origin: string | null;
  code: string | null;
  message: string | null;
  user: string | null;
  severity: Severity;
  extra: Record<string, unknown>;
  table: string;
  key: string | null;
  traceSql: string | null;
}

export interface ErrorsPage {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  rows: ErrorRow[];
  skipped: { source: string; reason: string }[];
  elapsedMs: number;
}

export interface RecurringError {
  source: string;
  sourceLabel: string;
  category: string;
  table: string;
  origin: string | null;
  message: string | null;
  count: number;
  firstAt: string;
  lastAt: string;
}

export interface ErrorsQuery {
  source?: string;
  page: number;
  pageSize: number;
  from?: string;
  to?: string;
  search?: string;
  severity?: Severity;
}

/* ---------------- SQL activity ---------------- */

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

/* ---------------- Activity history (saved locally by the server) ---------------- */

/** One statement the sampler saw executing. Sampled every few seconds, so fast statements are missing. */
export interface SampledActivity {
  id: number;
  db: string | null;
  sessionId: number;
  requestStart: string | null;
  firstSeen: string;
  lastSeen: string;
  samples: number;
  action: string;
  command: string | null;
  procName: string | null;
  statement: string | null;
  tables: string | null;
  loginName: string | null;
  hostName: string | null;
  clientAddress: string | null;
  programName: string | null;
  jobName: string | null;
  elapsedMs: number | null;
  cpuMs: number | null;
  logicalReads: number | null;
  writes: number | null;
  rowsAffected: number | null;
  /** running = seen while executing; last = the session's last finished batch, picked up afterwards. */
  capture: 'running' | 'last';
  /** The application it came from: service name (from the pod name), "SQL Agent", or the client's application name. */
  app: string | null;
  /** How it ended, as far as SQL Server recorded it. unknown = it ended and nothing recorded how. */
  outcome: 'running' | 'ok' | 'failed' | 'warning' | 'unknown';
  /** The outcome in a few words, e.g. "Job step failed". */
  outcomeLabel: string;
  /** Where the outcome comes from and what it does and does not say. */
  outcomeDetail: string;
}

/** One SQL Server Audit record. */
export interface AuditEvent {
  id: number;
  eventTime: string;
  action: string;
  actionId: string;
  succeeded: boolean;
  sessionId: number | null;
  db: string | null;
  schemaName: string | null;
  objectName: string | null;
  classType: string | null;
  loginName: string | null;
  sessionLogin: string | null;
  dbUser: string | null;
  hostName: string | null;
  clientIp: string | null;
  programName: string | null;
  statement: string | null;
  /** The application it came from: service name (from the pod name), "SQL Agent", or the client's application name. */
  app: string | null;
}

export interface HistoryPage<T> {
  rows: T[];
  total: number;
  totalPages: number;
  page: number;
  pageSize: number;
}

export interface HistoryQuery {
  scope: SqlScope;
  from?: string;
  to?: string;
  action?: string;
  search?: string;
  /** Text to find in the Who columns only. */
  who?: string;
  whoType?: 'agent' | 'user' | 'maui' | 'other';
  /** Only this login. */
  login?: string;
  /** Leave this login out. */
  notLogin?: string;
  /** Only this application (exact). */
  app?: string;
  /** Sampled log only: how the row was captured. */
  capture?: 'running' | 'last';
  /** Sampled log only: how it ended. "unknown" = nothing saved (still running, or not recorded). */
  outcome?: 'failed' | 'warning' | 'ok' | 'unknown';
  page: number;
  pageSize: number;
}

export interface HistoryStatus {
  server: string;
  retentionDays: number;
  sampler: { enabled: boolean; intervalMs: number; lastPollAt: string | null; lastError: string | null };
  audit: {
    enabled: boolean;
    auditName: string;
    /** null = not checked yet. */
    found: boolean | null;
    auditEnabled: boolean | null;
    filePattern: string | null;
    lastReadAt: string | null;
    lastError: string | null;
  };
  totals: { sampledRows: number; sampledOldest: string | null; auditRows: number; auditOldest: string | null };
  auditSetupScript: string;
}
/** Outcome of the last run of a SQL Agent job. */
export type JobStatus = 'running' | 'failed' | 'succeeded' | 'retry' | 'cancelled' | 'never';

/** A SQL Server Agent job with its last outcome. */
export interface AgentJob {
  jobId: string;
  name: string;
  enabled: boolean;
  description: string | null;
  category: string | null;
  owner: string | null;
  steps: number;
  /** What kind of steps it has: "T-SQL", "SSIS package", "Command line", … */
  kinds: string[];
  /** Stored procedures its steps call. */
  procs: string[];
  /** Files, folders, SSIS packages and log files its steps name. */
  files: string[];
  /** Start of the first step's command, on one line. */
  preview: string | null;
  /** The commands of all steps, for searching. */
  commandText: string | null;
  status: JobStatus;
  lastRunAt: string | null;
  lastSeconds: number | null;
  /** The job outcome message of the last run. */
  lastMessage: string | null;
  /** "2 · Load files": the step that failed in the last run. */
  failedStep: string | null;
  /** What that step reported. */
  failedMessage: string | null;
  lastFailedAt: string | null;
  runs7d: number;
  failed7d: number;
  runningSince: string | null;
  nextRunAt: string | null;
  modifiedAt: string | null;
}

export interface AgentJobs {
  server: string;
  /** False when the login cannot read msdb job tables. */
  available: boolean;
  reason: string | null;
  /** Category, running now and next run could be read. */
  extras: boolean;
  /** Date of the oldest run SQL Server Agent still keeps, and how many history rows it holds. */
  historySince?: string | null;
  historyRows?: number;
  jobs: AgentJob[];
}

export interface AgentJobStep {
  stepId: number;
  name: string;
  subsystem: string | null;
  /** The subsystem in plain words. */
  kind: string;
  db: string | null;
  command: string | null;
  /** File the step writes its output to. */
  outputFile: string | null;
  procs: string[];
  files: string[];
}

export interface AgentJobRunStep {
  stepId: number;
  stepName: string | null;
  status: JobStatus;
  at: string | null;
  seconds: number;
  message: string | null;
  sqlMessageId: number;
  sqlSeverity: number;
  retries: number;
}

export interface AgentJobRun {
  status: JobStatus;
  at: string | null;
  seconds: number | null;
  message: string | null;
  steps: AgentJobRunStep[];
}

export interface AgentJobDetail {
  steps: AgentJobStep[];
  runs: AgentJobRun[];
}

/** One SQL Server's error log, as read for the Login failures page. */
export interface LoginFailureServer {
  server: string;
  available: boolean;
  /** Why the error log could not be read. */
  reason: string | null;
  /** Error log files SQL Server keeps. */
  files: number;
  /** When the oldest of those files was last written. */
  oldestFileAt: string | null;
  failures: number;
}

/** Failed logins with the same server, login, reason and client. */
export interface LoginFailureGroup {
  server: string;
  login: string | null;
  kind: string;
  /** Short name of the kind of failure. */
  title: string;
  /** The reason SQL Server wrote. */
  reason: string;
  database: string | null;
  clientIp: string | null;
  /** Host name the client address reports on its current connections, when known. */
  clientHost: string | null;
  count: number;
  firstAt: string;
  lastAt: string;
  /** The likely cause, in plain words. */
  cause: string;
  /** What to check or fix. */
  check: string;
}

/** One "Login failed" line of an error log. */
export interface LoginFailureEvent {
  at: string;
  server: string;
  login: string | null;
  kind: string;
  clientIp: string | null;
  clientHost: string | null;
  text: string;
}

export interface LoginFailures {
  days: number;
  from: string;
  total: number;
  /** At most this many log lines are sent. */
  eventLimit: number;
  servers: LoginFailureServer[];
  groups: LoginFailureGroup[];
  events: LoginFailureEvent[];
}
