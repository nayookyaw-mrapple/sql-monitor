/** Login failures page. Shapes of the JSON the API sends and accepts. */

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
