import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  { path: 'dashboard', title: 'Dashboard · SQL Monitor', loadComponent: () => import('./pages/dashboard/dashboard').then((m) => m.Dashboard) },
  {
    path: 'latest-changes',
    title: 'Latest changes · SQL Monitor',
    loadComponent: () => import('./pages/latest-changes/latest-changes').then((m) => m.LatestChanges),
  },
  { path: 'errors', title: 'Errors · SQL Monitor', loadComponent: () => import('./pages/errors/errors').then((m) => m.Errors) },
  {
    path: 'login-failures',
    title: 'Login failures · SQL Monitor',
    loadComponent: () => import('./pages/login-failures/login-failures').then((m) => m.LoginFailuresPage),
  },
  // The page used to be at /jobs: old bookmarks still open it.
  { path: 'jobs', pathMatch: 'full', redirectTo: 'agent-jobs' },
  { path: 'agent-jobs', title: 'SQL Agent jobs · SQL Monitor', loadComponent: () => import('./pages/agent-jobs/agent-jobs').then((m) => m.AgentJobsPage) },
  {
    path: 'replication',
    title: 'Replication health · SQL Monitor',
    loadComponent: () => import('./pages/replication/replication').then((m) => m.ReplicationPage),
  },
  {
    path: 'disk-space',
    title: 'Disk and file space · SQL Monitor',
    loadComponent: () => import('./pages/disk-space/disk-space').then((m) => m.DiskSpacePage),
  },
  {
    path: 'supplier-ftp',
    title: 'Supplier FTP · SQL Monitor',
    loadComponent: () => import('./pages/supplier-ftp/supplier-ftp').then((m) => m.SupplierFtpPage),
  },
  {
    path: 'procedures',
    title: 'Procedure usage · SQL Monitor',
    loadComponent: () => import('./pages/procedures/procedures').then((m) => m.Procedures),
  },
  { path: 'sql', title: 'SQL activity · SQL Monitor', loadComponent: () => import('./pages/sql-activity/sql-activity').then((m) => m.SqlActivity) },
  { path: 'activity', title: 'Live activity · SQL Monitor', loadComponent: () => import('./pages/activity/activity').then((m) => m.Activity) },
  { path: 'tables', title: 'History tables · SQL Monitor', loadComponent: () => import('./pages/tables/tables').then((m) => m.Tables) },
  { path: 'modules/:module', title: 'Module · SQL Monitor', loadComponent: () => import('./pages/tables/tables').then((m) => m.Tables) },
  {
    path: 'tables/:name',
    title: 'Table · SQL Monitor',
    loadComponent: () => import('./pages/table-viewer/table-viewer').then((m) => m.TableViewer),
  },
  { path: '**', redirectTo: 'dashboard' },
];
