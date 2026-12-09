import { Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ApiService } from './core/api.service';
import { ContextService } from './core/context.service';
import { ModuleSummary } from './models';
import { ErrorAlerts } from './shared/error-alerts';
import { MENU_ERROR_COUNT_REFRESH_MS, MODULE_NAMES } from './constants';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, ErrorAlerts],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly ctx = inject(ContextService);
  private readonly api = inject(ApiService);
  protected readonly modules = signal<ModuleSummary[]>([]);
  protected readonly dbName = signal('Connecting…');
  protected readonly navOpen = signal(false);
  /** The note explaining which pages use Site and Season is open. */
  protected readonly ctxNote = signal(false);

  protected readonly errors24h = signal(0);
  protected readonly login = signal('');

  constructor() {
    effect(() => {
      this.ctx.key();
      untracked(() => {
        this.loadModules();
        this.loadErrorCount();
      });
    });
    const timer = setInterval(() => this.loadErrorCount(), MENU_ERROR_COUNT_REFRESH_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  private loadErrorCount(): void {
    if (!this.ctx.ready()) return;
    this.api.errorSources().subscribe({
      next: (r) => this.errors24h.set(r.sources.reduce((n, s) => n + s.last24h, 0)),
      error: () => {},
    });
  }

  protected moduleName(code: string): string {
    return MODULE_NAMES[code] ?? code.toUpperCase();
  }

  protected async retry(): Promise<void> {
    await this.ctx.load();
  }

  protected switchTarget(id: string): void {
    this.modules.set([]);
    this.errors24h.set(0);
    void this.ctx.setTarget(id);
  }

  private loadModules(): void {
    if (!this.ctx.ready()) return;
    this.api.summary().subscribe({
      next: (s) => {
        this.modules.set(s.modules);
        this.dbName.set(`${s.server} / ${s.database} · ${s.auth === 'windows' ? 'Windows auth' : 'SQL login'}: ${s.login}`);
        this.login.set(`${s.auth === 'windows' ? 'Windows' : 'SQL'}: ${s.login}`);
      },
      error: () => this.dbName.set('Disconnected'),
    });
  }
}
