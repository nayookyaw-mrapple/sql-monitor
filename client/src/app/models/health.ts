/** Shapes of the Replication health and Disk space pages. */

export type HealthLevel = 'ok' | 'warning' | 'error';

export interface HealthIssue {
  severity: 'error' | 'warning' | 'info';
  text: string;
}

/* ---------------- Replication ---------------- */

/** A Log Reader or Distribution agent. */
export interface ReplicationAgent {
  id: number;
  name: string;
  jobName: string | null;
  jobEnabled: boolean | null;
  /** Whether its SQL Agent job is running; null when msdb could not be read. */
  running: boolean | null;
  runningSince: string | null;
  stoppedAt: string | null;
  runStatus: number | null;
  /** stopped, started, succeeded, in progress, idle, retrying, failed, no history. */
  status: string;
  lastAt: string | null;
  latencyMs: number | null;
  deliveredCommands: number | null;
  ratePerSecond: number | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
}

export interface ReplicationCanary {
  table: string;
  publisherAt: string | null;
  subscriberAt: string | null;
  publisherAgeSeconds: number | null;
  subscriberAgeSeconds: number | null;
  behindSeconds: number | null;
}

export interface ReplicationTrendPoint {
  at: string;
  logReaderMs: number | null;
  distributionMs: number | null;
  totalMs: number | null;
  commands: number;
}

/** One published database going to one subscriber database. */
export interface ReplicationLink {
  id: number;
  name: string;
  publisherDb: string;
  publication: string;
  subscriber: string | null;
  subscriberDb: string;
  subscriptionType: 'push' | 'pull';
  articles: number | null;
  latencyMs: number | null;
  undelivered: number | null;
  deliveredInStore: number | null;
  logReader: ReplicationAgent | null;
  distribution: ReplicationAgent;
  canary: ReplicationCanary | null;
  trend: ReplicationTrendPoint[];
}

export interface ReplicationError {
  id: number;
  at: string;
  source: string | null;
  lines: { code: string | null; text: string }[];
}

export interface ReplicationOverview {
  server: string;
  available: boolean;
  /** True when the server simply has no replication to report. */
  noDistributor: boolean;
  reason: string | null;
  distributionDb?: string;
  checkedAt?: string;
  health: HealthLevel;
  issues: HealthIssue[];
  links: ReplicationLink[];
  errorsLastHour?: number;
  errors24h?: number;
  errors7d?: number;
  errors: ReplicationError[];
  trendHours?: number;
  thresholds?: { latencyWarningMs: number; latencyErrorMs: number; backlogWarning: number; backlogError: number };
}

/* ---------------- Disk and file space ---------------- */

export interface StorageVolume {
  mount: string;
  label: string | null;
  totalMb: number;
  freeMb: number;
  freePercent: number;
  dataMb: number;
  logMb: number;
  otherMb: number;
  files: number;
  growthMbPerDay: number | null;
  growingDatabases: string[];
  daysUntilFull: number | null;
}

export interface StorageFile {
  db: string;
  name: string;
  type: 'data' | 'log' | string;
  path: string;
  mount: string | null;
  state: string;
  sizeMb: number;
  /** "none", "10%" or "64 MB". */
  growth: string;
  nextGrowthMb: number;
  maxMb: number | null;
}

export interface StorageDatabase {
  name: string;
  state: string;
  recovery: string;
  logWait: string | null;
  dataMb: number;
  dataUsedMb: number | null;
  logMb: number;
  logUsedMb: number | null;
  logUsedPercent: number | null;
  totalMb: number;
  growthMbPerDay: number | null;
  trend: { day: string; mb: number }[];
  files: StorageFile[];
}

export interface TempDbSession {
  sessionId: number;
  login: string | null;
  host: string | null;
  program: string | null;
  status: string | null;
  lastRequestAt: string | null;
  userMb: number;
  internalMb: number;
}

export interface StorageTempDb {
  totalMb: number;
  freeMb: number;
  usedPercent: number;
  userMb: number;
  internalMb: number;
  versionStoreMb: number;
  logMb: number;
  logUsedMb: number | null;
  files: StorageFile[];
  sessions: TempDbSession[];
}

export interface FileGrowthEvent {
  at: string;
  kind: 'grow' | 'shrink';
  fileType: 'data' | 'log';
  db: string | null;
  file: string | null;
  mb: number;
  ms: number | null;
  app: string | null;
  login: string | null;
}

export interface StorageOverview {
  server: string;
  available: boolean;
  reason: string | null;
  checkedAt?: string;
  health?: HealthLevel;
  issues?: HealthIssue[];
  volumes?: StorageVolume[];
  databases?: StorageDatabase[];
  tempdb?: StorageTempDb;
  growthEvents?: FileGrowthEvent[];
  growthEventsReason?: string | null;
  /** Oldest moment the default trace still covers; events before it are gone. */
  growthEventsFrom?: string | null;
  trendReason?: string | null;
  trendDays?: number;
  thresholds?: {
    volumeFreeWarningPercent: number;
    volumeFreeErrorPercent: number;
    daysUntilFullWarning: number;
    daysUntilFullError: number;
    logUsedWarningPercent: number;
  };
}
