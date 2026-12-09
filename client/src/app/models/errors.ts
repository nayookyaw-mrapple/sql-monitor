/** Errors & failures page. Shapes of the JSON the API sends and accepts. */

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
