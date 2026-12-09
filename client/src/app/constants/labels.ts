/** Names shown for codes that come from the database. */

/** Module prefix of a table name (ma_, cs_, …) to the module's name. */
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

/** How a table is filtered by row-level security. */
export const RLS_LABEL: Record<string, string> = {
  none: '',
  site: 'Site',
  season: 'Season',
  season_site: 'Season + Site',
  other: 'Filtered',
};
