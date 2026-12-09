/** History tables, their rows, the dashboard summary and the live change feed. Shapes of the JSON the API sends and accepts. */
import { DataContext, RlsKind } from './context';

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
