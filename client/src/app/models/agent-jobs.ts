/** SQL Agent jobs page. Shapes of the JSON the API sends and accepts. */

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
  /** Who or what started the last run: "User MRA\jane.doe", "Schedule 73 (Every 5 minutes)". Null when not recorded. */
  startedBy: string | null;
  /** The login when the last run was started by hand. */
  startedByPerson: string | null;
  /** The login when the last run was stopped by hand before it finished. */
  stoppedByPerson: string | null;
  /** "2 · Load files": the step that failed in the last run. */
  failedStep: string | null;
  /** What that step reported. */
  failedMessage: string | null;
  lastFailedAt: string | null;
  runs7d: number;
  failed7d: number;
  runningSince: string | null;
  nextRunAt: string | null;
  /** When the job was last changed. For a disabled job this is usually when it was switched off. */
  modifiedAt: string | null;
  /** False when SQL Server Agent keeps no run of this job any more: the outcome then comes from the job's own summary. */
  historyKept: boolean;
  /** Steps whose own last run failed, even when the job went on and ended as succeeded. */
  stepFailures: AgentStepFailure[];
  /** Names of its active schedules. Null when the schedules could not be read. */
  schedules: string[] | null;
  /** Schedules attached to it that are themselves disabled. */
  schedulesOff: number;
  /** Has at least one active schedule. Null when the schedules could not be read. */
  scheduled: boolean | null;
}

/** A step that failed the last time it ran. */
export interface AgentStepFailure {
  /** "17 · HQ - Packaging FTP GET" */
  step: string;
  at: string | null;
}

export interface AgentJobs {
  server: string;
  /** False when the login cannot read msdb job tables. */
  available: boolean;
  reason: string | null;
  /** Category, running now and next run could be read. */
  extras: boolean;
  /** The schedules could be read. */
  schedulesKnown?: boolean;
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
  /** The step's own last run, which Agent keeps on the step after the history rows are gone. Null: never run. */
  lastStatus: JobStatus | null;
  lastRunAt: string | null;
  lastSeconds: number | null;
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
