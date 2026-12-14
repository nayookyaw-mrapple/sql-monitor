/** Supplier FTP page. Shapes of the JSON the API sends. */

/** One file or folder in a supplier's FTP folder. */
export interface SupplierFtpFile {
  name: string;
  kind: 'file' | 'folder' | 'link';
  /** Bytes; null for a folder or when the FTP server does not tell. */
  size: number | null;
  /** When it was last written; null when the FTP server does not tell. */
  modifiedAt: string | null;
}

/** One of a supplier's two folders. */
export interface SupplierFtpFolder {
  /** collect = the supplier puts files here for us; send = we put files here for the supplier. */
  role: 'collect' | 'send';
  /** The folder as the database names it. */
  folder: string;
  ok: boolean;
  /** Why the folder could not be listed. */
  error: string | null;
  /** When a file was last put into or taken out of the folder; null when the FTP server does not tell. */
  changedAt: string | null;
  /** More files than the server sends. */
  truncated: boolean;
  files: SupplierFtpFile[];
}

/** One supplier's FTP server and what its folders hold. */
export interface SupplierFtpSite {
  /** CompanyID of the supplier. */
  id: number;
  name: string;
  host: string;
  port: number;
  user: string;
  ok: boolean;
  /** Why the FTP server could not be read. */
  error: string | null;
  checkedAt: string;
  /** How long the FTP server took. */
  ms: number;
  /** 'local' = times are in this server's time; 'server' = as the FTP server's own clock gives them. */
  times: 'local' | 'server' | null;
  folders: SupplierFtpFolder[];
}

export interface SupplierFtpOverview {
  database: string;
  /** Why the suppliers could not be read from the database. */
  reason: string | null;
  sites: SupplierFtpSite[];
}
