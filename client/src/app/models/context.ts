/** Selected database, and the Site / Season it is read with. Shapes of the JSON the API sends and accepts. */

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
