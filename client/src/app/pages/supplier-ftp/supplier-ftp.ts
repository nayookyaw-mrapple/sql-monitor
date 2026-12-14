import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { ApiService, errorMessage } from '../../core/api.service';
import { SupplierFtpFile, SupplierFtpFolder, SupplierFtpOverview, SupplierFtpSite } from '../../models';
import { AutoRefresh } from '../../shared/auto-refresh';
import { AgoPipe } from '../../shared/format';
import { PAGE_REFRESH, SUPPLIER_FTP_REFRESH_OPTIONS, SUPPLIER_FTP_ROWS } from '../../constants';

const KB = 1024;

/** "850 B", "5.0 KB", "1.2 MB". */
export function fileSize(bytes: number | null): string {
  if (bytes === null) return '—';
  if (bytes < KB) return `${bytes} B`;
  if (bytes < KB * KB) return `${(bytes / KB).toFixed(1)} KB`;
  return `${(bytes / (KB * KB)).toFixed(1)} MB`;
}

/** Files only: a folder inside the folder is not something waiting to be taken. */
const filesIn = (folder: SupplierFtpFolder) => folder.files.filter((f) => f.kind === 'file');

@Component({
  selector: 'app-supplier-ftp',
  imports: [DecimalPipe, AgoPipe, AutoRefresh],
  templateUrl: './supplier-ftp.html',
  styleUrl: './supplier-ftp.scss',
})
export class SupplierFtpPage {
  protected readonly autoRefresh = PAGE_REFRESH.supplierFtp;
  protected readonly refreshOptions = SUPPLIER_FTP_REFRESH_OPTIONS;
  protected readonly fileSize = fileSize;
  protected readonly firstRows = SUPPLIER_FTP_ROWS;
  private readonly api = inject(ApiService);

  protected readonly data = signal<SupplierFtpOverview | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly updatedAt = signal<Date | null>(null);
  /** Folders whose whole list is open, as "supplier id:role". */
  protected readonly opened = signal<ReadonlySet<string>>(new Set());

  protected readonly sites = computed(() => this.data()?.sites ?? []);
  protected readonly unread = computed(() => this.sites().filter((s) => !s.ok));
  /** Files the suppliers have put out for us that are not collected yet. */
  protected readonly toCollect = computed(() => this.count('collect'));
  /** Files we have put out for the suppliers that they have not taken yet. */
  protected readonly notTaken = computed(() => this.count('send'));
  protected readonly oldest = computed<SupplierFtpFile | null>(() => {
    const dated = this.sites()
      .flatMap((s) => s.folders.filter((f) => f.role === 'collect').flatMap(filesIn))
      .filter((f) => f.modifiedAt);
    return dated.length ? dated.reduce((a, b) => (a.modifiedAt! <= b.modifiedAt! ? a : b)) : null;
  });

  constructor() {
    this.load();
  }

  load(refresh = false): void {
    this.loading.set(true);
    this.api.supplierFtp(refresh).subscribe({
      next: (r) => {
        this.data.set(r);
        this.error.set(null);
        this.loading.set(false);
        this.updatedAt.set(new Date());
      },
      error: (err) => {
        this.error.set(errorMessage(err));
        this.loading.set(false);
        this.updatedAt.set(new Date());
      },
    });
  }

  protected fileCount(folder: SupplierFtpFolder): number {
    return filesIn(folder).length;
  }

  /** Files of the supplier's collect folder: what the badge beside its name counts. */
  protected waiting(site: SupplierFtpSite): number {
    return site.folders.filter((f) => f.role === 'collect').reduce((n, f) => n + filesIn(f).length, 0);
  }

  protected isOpen(site: SupplierFtpSite, folder: SupplierFtpFolder): boolean {
    return this.opened().has(`${site.id}:${folder.role}`);
  }

  protected rows(site: SupplierFtpSite, folder: SupplierFtpFolder): SupplierFtpFile[] {
    return this.isOpen(site, folder) ? folder.files : folder.files.slice(0, SUPPLIER_FTP_ROWS);
  }

  protected toggle(site: SupplierFtpSite, folder: SupplierFtpFolder): void {
    const key = `${site.id}:${folder.role}`;
    const next = new Set(this.opened());
    if (!next.delete(key)) next.add(key);
    this.opened.set(next);
  }

  private count(role: SupplierFtpFolder['role']): number {
    return this.sites().reduce((n, s) => n + s.folders.filter((f) => f.role === role).reduce((m, f) => m + filesIn(f).length, 0), 0);
  }
}
