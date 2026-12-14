# SQL Monitor

Read-only monitor for the `*HistoryT` audit tables in **MrApple_DEV** (MRA-SQL-UAT-01).

- `server/` – ASP.NET Core 9 API (.NET, `Microsoft.Data.SqlClient`, GET only). Needs the .NET 9 SDK.
- `client/` – Angular 22 app (Dashboard, Latest changes, Live activity, All tables, per-module menus, table viewer)

## Run (development)

```bash
npm run install:all
npm run dev:server     # API on http://localhost:3000 (dotnet watch)
npm run dev:client     # UI  on http://localhost:4300 (proxies /api to :3000)
```

The npm scripts only wrap `dotnet`: `dotnet run --project server/src/API` does the same as `dev:server` without
the file watcher, and `server/SqlMonitor.sln` opens in Visual Studio / Rider.

Connection settings live in `server/.env` (copy from `server/.env.example`). `.env` is git-ignored. Real
environment variables with the same names win over the file.

### Windows Authentication

Set `DB_AUTH=windows` in `server/.env` (no user/password needed). The server then connects as the Windows
account **running the server process** (Integrated Security). Set `DB_AUTH=sql` to go back to `DB_USER` /
`DB_PASSWORD`. The header shows which login is in use. If the server is later run as a Windows service, it
connects as that service account, so grant that account read access. No ODBC driver is needed
(`DB_ODBC_DRIVER`, used by the earlier Node.js server, is ignored).

## Run (single server)

```bash
npm run build && npm start   # UI + API on http://localhost:3000
```

The API serves the built UI from `client/dist/client/browser` when it exists.

## Server layout

```
server/
  SqlMonitor.sln
  .env                      settings (git-ignored)      data/history.db   activity history (git-ignored)
  src/API/
    Program.cs, Startup.cs  host, logging (Serilog), request pipeline
    Configuration/          settings (.env + environment), file locations
    Constants/              every fixed number and name: setting defaults, limits (also those inside the SQL), cache times, schedules, allowed values, regular expressions
    Controllers/            the /api routes
    Middleware/             read-only guard (405), database selection (X-Target)
    Filters/                errors -> { "error": "..." } responses
    Infrastructure/         read-only SQL access, value formatting
    Services/               catalog, monitor, errors, SQL activity, history store, sampler, audit reader
  test/API.Tests/           unit tests (`npm test` or `dotnet test server/SqlMonitor.sln`)
```

`/swagger` lists the API routes.

## Client layout

```
client/src/app/
  app.ts, app.html, app.scss   shell: menu, top bar, new-error alerts
  app.routes.ts                the pages and their URLs
  constants/                   every fixed number and name: intervals, page sizes, storage keys, labels, export colours
  models/                      shapes of the JSON the API sends and accepts, one file per area
  core/                        API service, selected database / site / season
  shared/                      auto-refresh, date range, pager, new-error alerts, formatting
  pages/<page>/                one folder per page: <page>.ts, <page>.html, <page>.scss
```

A value that could change (an interval, a page size, a name saved in the browser) belongs in `constants/`, not in
the page. Export column lists stay beside their page (`*-export.ts`).

**Publishing** (`dotnet publish server/src/API -c Release -o <folder>`): put `.env` next to `API.dll` (relative
paths such as `data/history.db` are resolved from the folder holding `.env`) and copy the built UI into a
`wwwroot` folder beside it. `SQLMONITOR_ROOT` overrides the folder.

## Logs

The server writes its log to the console and to a text file.

- **Console:** coloured by level (information, warning, error) and by kind of value. When the output is redirected
  (a file, or the pod log in Kubernetes) no colour codes are written.
- **Files:** one a day in `server/logs` (git-ignored), named `monitor-20261210.txt`. Each line has the full
  date and time, the level, the class it came from and the message; an error is followed by its stack trace.
- **Retention:** files older than 30 days are deleted when a new day's file starts.

| Setting (`server/.env`) | Default | Meaning |
|---|---|---|
| `LOG_PATH` | `logs` | Folder of the log files: inside the server folder, or a full path. `off` = no log files. |
| `LOG_RETENTION_DAYS` | `30` | Log files older than this are deleted. |

## Choosing the database

The **Database** selector in the header is set up with two lines in `server/.env`:

```
DB_SERVERS=MRA-SQL-UAT-01,hq-sql-sites-01
DB_DATABASES=MrApple_DEV,MrApple,MrApple_UAT_MTM
```

`DB_SERVERS` lists the SQL Servers to search. `DB_DATABASES` lists the databases to show, and **the first one found
is the default** (opened first). Entries are database names, or `server/database` when the same name exists on
several servers. Leave `DB_DATABASES` empty to show every database with `*HistoryT` tables. Databases that aren't
listed are hidden and the API refuses them. The choice is sent on every request as the `X-Target` header, and
Site/Season are remembered separately for each database.

- Every database, the default included, is only monitored (row-count polling, last-change scan) while someone is
  viewing it, and monitoring stops after `TARGET_IDLE_MS` (default 1 hour; 10 minutes in this project's .env) with
  nobody viewing it. When nobody has the app open, the backend doesn't query SQL Server, except for the
  always-on activity history on the servers in `HISTORY_SERVERS` (see "Activity history" below).
- Site/Season is only shown for databases that use row-level security. The per-site databases on
  hq-sql-sites-01 don't, so they show "All sites & seasons".
- Error sources whose table doesn't exist in the selected database are hidden automatically.
- The database list is refreshed every 30 minutes; restart the server after changing `DB_SERVERS` or `DB_DATABASES`.

## Site and Season (row-level security)

275 of the 530 history tables have SQL Server row-level security filtering on `SiteID` and/or `Season`
via `SESSION_CONTEXT`. Without a context, SQL defaults to HQ (SiteID 1) and the current calendar year,
so most tables look empty.

The **Site** and **Season** selectors in the header are sent on every request as `X-Site-Id` / `X-Season`
headers. The server validates them against `sw_Environment_Site_DBT` / `sw_SeasonT` and runs
`sp_set_session_context` at the start of every query batch (always resetting both keys, so pooled
connections never leak context).

## Read-only guarantees

The `maui` login is `db_owner`, so read-only is enforced by the service:

- only `GET`/`HEAD`/`OPTIONS` routes; anything else returns 405
- every statement comes from a fixed SELECT template; table/column names must exist in the catalog and are bracket-quoted
- all user values are bound parameters
- `Db.AssertReadOnly()` rejects any statement containing DML/DDL/EXEC keywords
- two exceptions, both fixed text in `Db.cs` that no caller can change: `xp_readerrorlog` and `xp_enumerrorlogs`,
  the system procedures that read the SQL Server error log for the Login failures page. They only read.
- the Supplier FTP page talks to FTP servers, not SQL Server: it only logs in and lists folders (see that page's section)
- data queries use `READ UNCOMMITTED` so long scans never block application writes (set `READ_UNCOMMITTED=false` to change)

## Performance notes

- Rows are ordered by `HistoryDateTime DESC` (falls back to HistoryDate / ModifiedDateTime / CreatedDateTime / identity).
- **No history table has an index on `HistoryDateTime`**, and clustered keys are `newid()` GUIDs, so sorting needs a full
  scan. Small tables are instant. The 28 tables with 1M+ rows can take from seconds to minutes. Use the date-range filter,
  which is much faster. Navigating away or pressing *Cancel* cancels the SQL query.
- *Live activity* polls row counts from `sys.dm_db_partition_stats` (instant, all sites) to detect new history rows.
- *Latest changes* and *Last change* are computed in the background per Site/Season, for tables up to
  `LAST_CHANGE_SCAN_MAX_ROWS` (default 1M).

## Date range

Latest changes, Errors and the table viewer share one date filter: **24 h · 7 days (default) · 30 days · All time ·
Custom** (exact from/to date-times). Presets are rolling windows, recalculated on every refresh. The choice is
kept in the URL (`?range=30d`, `?range=custom&from=…&to=…`), so it can be bookmarked or shared.

## Errors & failures page

One feed (newest first, paginated, searchable, plus a "Recurring errors" tab that groups identical messages):

| Source | Table | Filtered by Site/Season |
|---|---|---|
| SQL Agent job failures (failed / retry / cancelled steps) | `msdb.dbo.sysjobhistory` + `sysjobs` + `sysjobsteps` | no (server-wide) |
| Application errors | `ma_ApplicationErrorT` | no |
| Packaging app errors | `pk_App_Error_LogT` | no |
| NAV transmission errors (status `E`) | `xml_NAV_TransmissionT` | season |
| XML load validation errors | `pk_xml_Load_Transaction_ErrorT` | no |
| XML monitor errors | `xml_Monitor_ErrorT` | season |
| Pallet errors | `ma_Pallet_ErrorT` | site + season |
| Production run errors | `pp_RunT.ErrorDesc` | season |
| HQ exceptions (warnings) | `hq_ExceptionT` | season |

Sources live in `server/src/API/Services/ErrorSources.cs`. To add one, append an entry to `ErrorSource.All`.

**SQL Agent access:** the `maui` login cannot read `msdb` job history. Either a DBA grants it
(the page shows the exact script) or set `MSDB_USER` / `MSDB_PASSWORD` in `server/.env` to a login that can.
Access is re-checked every 5 minutes, so no restart is needed after the grant.

**Export.** "Export…" beside the filters opens the shared preview dialog (Excel or PDF). For Recent errors it
reads every error matching the period, source, search and severity, not just the page on screen: the newest
5,000 at most, 500 at a time. For Recurring errors it exports the groups listed. The severity cell keeps its
colour. Columns: `client/src/app/pages/errors/errors-export.ts`.

**By source.** Under the source cards: errors per source as a donut and a bar chart (the shared
`client/src/app/shared/breakdown.*`, without its own cards). Sources with no errors are left out. Click a slice
or bar to show only that source; click it again for all. The sources are counted for the last 24 hours, the last
7 days and all time only, so the charts follow the period picker on those three and show 7 days for "30 days"
and "Custom", saying so in the heading.

## New-error alerts (top bar)

The bell in the top bar counts what went wrong **after the browser tab was opened**, and opens a pop-up when
something new arrives. It checks every 5 seconds (the next check waits for the previous one to answer; the one-day
login failure read is cached for 4 seconds, longer ranges for a minute) and covers three things:

- **Errors & failures:** every error source of the selected database, severity error only (same Site / Season as
  the Errors page).
- **Login failures:** every server in `DB_SERVERS`.
- **SQL that failed:** sampled history rows of the selected server with a failed Result (failed job steps,
  deadlock victims).

The pop-up shows the count per kind and the newest 30 items; clicking one opens its page. "Do not pop up, only
count" keeps the count without the pop-up (remembered in the browser). "Start again from now" resets the starting
time. Switching database recounts for that database without popping up. Times are compared with the browser's
clock, so the PC and the SQL Servers must be in the same time zone. Nothing is stored on the server: closing the
tab forgets the count. Code: `client/src/app/shared/error-alerts.ts`.

## Login failures page

Connections SQL Server refused, with the likely cause: wrong password, login missing, database offline or missing,
secondary copy, login with no user in the database, and so on. Its own menu entry (`/login-failures`).

- **All servers at once.** It reads every server in `DB_SERVERS`, whatever database is selected. A client that still
  points at an old server fails there, not on the server you are looking at, so one server is not enough.
- **Source:** each server's error log, searched for "Login failed" with `xp_readerrorlog` (SQL Server records failed
  logins there by default). Site and Season do not apply.
- **By cause** groups the lines by server, login, reason and client address, newest first, with a count and the first
  and last time. **Log lines** lists the newest 1,000 raw lines.
- **Cause:** from the reason in the log line. For "Failed to open the database" the page also looks the database up
  in `sys.databases` on that server and says whether it is missing, offline, a secondary copy or online (then the
  login has no user in it).
- **Client:** the address in the log line. A host name is shown when that address has open connections on one of the
  servers that all report the same name. Otherwise the API asks Windows for the address's name (a reverse DNS lookup, then the
  local network name lookup Windows falls back to; no ports are scanned). The page never waits for DNS: lookups run in the background, 8 at a time, a
  page load waits at most 250 ms for them, and a name that arrives later shows on the next refresh. A name is kept
  for an hour and "no name" for 15 minutes. An address with no DNS record stays a bare address.
- **How far back:** as far as the error log files go (SQL Server keeps 7 by default and starts a new one at each
  restart). Period: 24 h, 7 days or 30 days. Results are cached for 60 seconds.
- **Access:** reading the error log needs `sysadmin`, `securityadmin` or `VIEW ANY ERROR LOG` (SQL Server 2022+).
  A server that refuses is listed as "could not be read" and the others still show.
- **Not covered:** connections that never reached SQL Server (wrong server name, firewall, network), and servers that
  are not in `DB_SERVERS`.

Code: `LoginFailureService` (reading, grouping), `LoginFailureText` (parsing and the cause wording, unit-tested),
`client/src/app/pages/login-failures`.

**Export.** "Export…" opens the same preview dialog as the history export (Excel or PDF) for the open tab (By cause,
or Log lines) with the server and search filters applied. Both use the app's colours: red header, and the failure name in the same red label as on screen.
Log lines export every page, up to the newest 1,000 lines the server sends. Code:
`client/src/app/pages/login-failures/login-failures-export.ts` (columns) and the shared
`client/src/app/pages/sql-activity/history-export-files.ts` (file building).

**By login.** Above the filters: failed logins per login as cards, a donut and a bar chart, for the period, server
and search chosen. Click a card, slice or bar to list only that login (both tabs and the export follow); click it
again, or the "Login: … ✕" button, to clear. It is the same component as "By app" on SQL activity
(`client/src/app/shared/breakdown.*`): the eight largest get a colour each, the rest are grey and one "Other" slice.

## SQL Agent jobs page

Every SQL Server Agent job on the selected database's server (`/agent-jobs`), searchable, with tiles for failed /
running / succeeded / disabled. Each row shows the last outcome, when it ran and how long it took, the next run,
runs and failures in the last 7 days, and the error of the step that failed. Clicking a job opens its recent runs
(every step with its message, SQL error number and retries) and the command of each step.

**Jobs that are not running.** A disabled job is marked "Switched off" with when it was last changed (for a disabled
job that is usually when it was switched off), and opening it says plainly that nothing it does is happening. An
enabled job without an active schedule is marked "No schedule". Search for a folder or procedure to find the job
that uses it and see whether that job runs at all. Two things survive after Agent has cleared a job's history rows,
and the page uses both: the job's own last outcome (`sysjobservers`), and each step's last outcome
(`sysjobsteps`). So a step that failed is still shown, also when the job went on and ended as succeeded
(filter "A step failed in its last run").

**Who switched a job off** cannot be shown for certain: SQL Server does not record who changes a job. The page shows
what it does record: when the job was last changed, its owner, and who started or stopped its last run (read from
the job's outcome message; a run started by hand names the login). Knowing it for certain needs a SQL Server Audit
on `msdb.dbo.sp_update_job`, which a DBA would have to create.

Read from `msdb.dbo.sysjobs`, `sysjobhistory` and `sysjobsteps` (the same access as the Agent source above).
Category, "running now" and next run also need `SELECT` on `msdb.dbo.syscategories` and `sysjobactivity`; the
outcome after the history is cleared needs `sysjobservers`, and schedules need `sysjobschedules` and
`sysschedules`. Without them the page still works, minus those parts, and shows the grant script. Agent keeps a limited history (by default 100 rows per job),
so older runs are not available. Code: `server/src/API/Services/AgentJobService.cs`, `client/src/app/pages/agent-jobs`.

**Export.** "Export…" opens the shared preview dialog (Excel or PDF) for the jobs listed, as filtered and sorted. The
outcome cell keeps the colour of its label on screen (failed red, retrying amber, running blue, succeeded green).
Columns: `client/src/app/pages/agent-jobs/agent-jobs-export.ts`.

## Replication health page

Transactional replication on the selected database's server (`/replication`), for example MrApple → REPL MrApple
on production. If the Log Reader or the Distribution agent stops, the subscriber goes stale and nothing reports
an error; this page is where that shows.

| Shown | Read from |
| --- | --- |
| Each agent: running or stopped, last report, last message, last error | `MSlogreader_agents` / `MSdistribution_agents` and their history tables in the distribution database; running state from `msdb.dbo.sysjobactivity` |
| Latency (Log Reader + Distribution) and a 24-hour chart, one point per 10 minutes | `MSlogreader_history.delivery_latency`, `MSdistribution_history.current_delivery_latency` |
| Commands waiting to be delivered | `MSdistribution_status` |
| Canary: age of the newest row on both sides | `_Canary_<database>` in the publisher and subscriber database, when both are on this server. A job writes the time into it every minute, so this is the true end-to-end delay to the nearest minute. |
| Recent errors (newest 100), with Excel / PDF export | `MSrepl_errors` |

**Verdict.** Error: an agent job is not running or reported a failure, latency of 5 minutes or more, 500,000 or
more commands waiting, or a canary row at the subscriber 10 minutes old. Warning: an agent retrying or silent for
15 minutes, latency of 1 minute, 50,000 commands waiting, a canary row 3 minutes old, the canary job itself
stopped, or an error in the last hour. The numbers are in `server/src/API/Constants/HealthThresholds.cs`.

A server without a distribution database shows "No replication". **Not covered:** merge and snapshot replication,
subscribers on another server (no canary comparison), and servers with no database in the database picker.
The Distribution agent measures latency only when it delivers, so a quiet period shows its running average.

Code: `ReplicationService`, `HealthController` (`api/replication`), `client/src/app/pages/replication`.

## Disk and file space page

Volumes, files and growth on the selected database's server (`/disk-space`).

| Shown | Read from |
| --- | --- |
| Volumes: size, free space, how much is data, log and other files | `sys.master_files` with `sys.dm_os_volume_stats` |
| Databases: data and log size, space used inside the data files, log in use and what the log is waiting on | `sys.databases`, `sys.allocation_units` of each database, the `Databases` performance counters |
| Files: size, growth setting, size of the next growth | `sys.master_files` |
| TempDB: user objects, internal objects, version store, log, and the sessions holding the most | `tempdb.sys.dm_db_file_space_usage`, `tempdb.sys.dm_db_session_space_usage` |
| Growth events: automatic growth and shrink of files | The default trace (event classes 92 to 95) |
| Growth per day and "full in" | Full backup sizes in `msdb.dbo.backupset` |

**Growth and "full in".** A full backup is as large as the data in use, so the slope of the backup sizes over the
last 30 days is the growth per day (it needs at least 5 backups covering 7 days). A volume is "full in" its free
space plus the room inside the growing databases' files, divided by their growth. Shrinking databases are left
out, because a file does not give space back to the volume by itself. Log volumes get no forecast. A step change,
such as a one-off load, tilts the slope for 30 days, so read the forecast next to the 60-day line in the table.

**Verdict.** Error: a volume under 8% free, or full in under 30 days. Warning: under 15% free, full in under
90 days, or a log of 1 GB or more that is 80% in use. Note: a file over 10 GB that grows by a percentage, because
its next growth is one very large step.

**Limits.** The default trace is five small files that SQL Server overwrites: on production it covered about five
hours when this was written, and the page says how far back it goes. Space used inside a database is unknown where
the login cannot open it. Databases are read every 30 seconds, used space and growth events every 5 minutes, the
backup history every 30 minutes; Refresh reads everything again.

Each of Databases, Files and Growth events exports to Excel and PDF through the shared dialog.
Code: `StorageService`, `HealthController` (`api/disk-space`), `client/src/app/pages/disk-space`.

## Supplier FTP page

Shows the files in each packaging supplier's FTP folders, to answer "did the supplier send it, and has it been collected?"
without logging in to the FTP servers by hand.

**Where the suppliers come from.** Nothing is set in `server/.env`. The page reads the selected database: every company in
`sw_CompanyT` with `PackageSupplierFlag = 1` and an FTP server, with the rows of `pk_Supplier_FTP_OverrideT` on top when that table
exists. These are the settings the SQL Agent step "HQ - Packaging FTP GET" uses, so the page looks where the job looks. A supplier
with two override rows (two servers or folder pairs) is shown twice. The FTP password is read by the server for the login and is
never sent to the browser. A database without these tables shows a note and no suppliers.

**What is shown.** Per supplier, two boxes side by side, one per folder:

- **Inbox (they send, we collect)**: the folder the supplier puts files in for us. A file here has not been collected yet.
- **Outbox (we send, they take)**: the folder our job puts files in for the supplier. A file here has not been removed by the supplier.

Each folder lists file name, size, when it was last written and how long it has been there (newest first, 25 shown until
"Show all"), and **Last changed**: when a file was last added to or removed from the folder, where the FTP server tells. A supplier
whose server does not answer in 10 seconds is shown as "Could not be reached" with the reason; the others are still listed.

**View only.** The server connects with plain FTP on port 21 (as the job does), lists the two folders and disconnects. It never
downloads, uploads, renames or deletes, and it opens no other folder.

**How often.** A listing is kept for 60 seconds per supplier (30 seconds when Refresh is pressed), so viewers do not keep logging
in to a supplier's server. Auto-refresh is off by default, so the page logs in only when it is opened or Refresh is pressed; it can be set to every 5 or 10 minutes.

**Times** are in the monitor server's time when the FTP server reports UTC (servers that support MLSD); otherwise they are the FTP
server's own clock, unchanged.

Code: `SupplierFtpService` (uses the FluentFTP package), `SupplierFtpController` (`api/supplier-ftp`), `client/src/app/pages/supplier-ftp`.

## Procedure usage page

Every procedure of the database: when it was last used and by whom (login, app or Agent job, host). Latest used / least recently used / no use recorded. "When" is the later of SQL Server's last-run time and the history; "by whom" comes from the history only, so it needs the server in `HISTORY_SERVERS` and goes back only as far as the history does.

Sources: `sys.procedures`, `sys.dm_exec_procedure_stats` and the sampled activity history. Its own menu entry (`/procedures`); code: `SqlActivityService.ProcedureUsageAsync`, `client/src/app/pages/procedures`.

## SQL activity & locks page

Live view of what SQL Server is doing, read from its own system views (needs `VIEW SERVER STATE`, which the
Windows login already has). Nothing is created or changed on the server. The scope selector switches between
**this database** and the **whole server**.

| Tab | Source | Shows |
| --- | --- | --- |
| Running now | `sys.dm_exec_requests`, `sys.dm_exec_sql_text` | Every executing request: stored procedure, current statement, running time, wait, blocked-by, CPU/reads, Agent job / app / login / host |
| Blocking & locks | `blocking_session_id`, `sys.dm_tran_*`, `sys.dm_tran_locks` | Blocking chains from the head blocker down (incl. idle sessions holding an open transaction), open transactions, locks grouped by session/object/mode |
| Deadlocks | `system_health` Extended Events files (`xml_deadlock_report`) | Victim and winner of each deadlock: procedure / SQL, lock wanted, objects, app. History as far back as SQL Server keeps the files (cached 60 s) |
| Procedure stats | `sys.dm_exec_procedure_stats` | Executions, average / slowest / last duration, CPU, reads per procedure since its plan was cached |

SQL Server does not record success/failure of individual procedure calls by default, so failures are only
visible through Agent job history and the application error tables on the Errors page.

### Activity history (who ran what)

Two more tabs keep a history in a local SQLite file (`server/data/history.db`, git-ignored). Apart from its own
log files it is the only thing SQL Monitor writes to; nothing is written to SQL Server. Rows are deleted after `HISTORY_RETENTION_DAYS` (30).

| Tab | Source | Complete? |
| --- | --- | --- |
| History (sampled) | Every `HISTORY_SAMPLE_MS` (5 s): what is running, plus the last batch each connected session finished since the previous poll | **No.** Quick queries are caught from the session afterwards, but only the newest batch per session per poll, and a session that connects, runs and disconnects between two polls is never seen. |
| Audit history | SQL Server Audit files, read with `sys.fn_get_audit_file` every `HISTORY_AUDIT_POLL_MS` (30 s) | **Yes**, for the audited databases: every INSERT / UPDATE / DELETE / EXECUTE with login, host, app, object and statement. |

- **By app.** At the top of both tabs: one card per application with its number of rows for the selected period
  and filters, a donut of the shares and a bar chart of rows per app. Click a card, slice, legend entry or bar to
  show only that app; click it again to clear. The app filter itself is left out of the counts, so the others stay
  visible while one is picked. The eight busiest apps each get a colour and keep it while they stay among the
  eight; the rest are grey and form one "Other" slice, because more colours than that cannot be told apart.
  "Show all" lists every app as a card and a bar. "Seen N×" counts a repeated quick query once for every time it
  was seen, where the list folds it into one row. Component: `client/src/app/shared/breakdown.*`; colours: `client/src/app/constants/charts.ts`;
  data: `api/history/{kind}/app-counts`.
- **Which servers:** `HISTORY_SERVERS` in `server/.env` (comma-separated, each also in `DB_SERVERS`). Empty = off.
  To add a server later, add its name and restart.
- **Always on:** unlike the rest of the app, the sampler and audit reader run all the time for those servers, even
  when nobody has the app open. The sampler is one small DMV query per interval, from the `master` database.
- **Two kinds of sampled row.** "Seen running" rows are one statement caught while executing, with CPU and reads.
  "After it finished" rows are the last batch a session sent (`sys.dm_exec_connections.most_recent_sql_handle`),
  picked up once it is idle: whole batch text, duration from the session's last request times, no CPU/reads; a
  procedure called directly shows only its name. To keep the file small, the same batch from the same login, host
  and app within one clock hour is one row with a count ("×N"), so an app repeating a query every few seconds does
  not add a row each time.
- **Sampled rows** hold login, host, client IP, app / Agent job, database, procedure, statement, action
  (INSERT / UPDATE / DELETE / …) and the tables named in the statement. Table names are a text match: they can
  include views or functions, and cannot see inside dynamic SQL or nested procedures. The monitor's own queries
  are left out.
- **Result column (sampled).** SQL Server keeps no success / failure per statement, so the Result shows an ending
  only where one was recorded, and "Not recorded" everywhere else; it never guesses. Sources: the outcome of the
  SQL Agent job step the statement ran in (`msdb.dbo.sysjobhistory`: succeeded, failed with Agent's message,
  retried, cancelled) and deadlock victims (`system_health`). A row seen in the newest sample shows "Running".
  Because Agent keeps only its newest 1,000 history rows (100 per job; about 20 minutes for the busy jobs on
  production), a background recorder (`OutcomeRecorder`, every 20 s for the `HISTORY_SERVERS`) saves each result
  onto the history rows as it appears. Rows sampled before this existed, or while SQL Monitor was stopped longer
  than Agent keeps its history, stay "Not recorded". A failed job step marks every statement seen in that step, not
  only the one that failed. A "×N" row shows the worst result among its runs. Statements from applications and SSMS
  are always "Not recorded": a complete per-statement result would need a DBA-created Extended Events session
  capturing `error_reported` and `attention`, which SQL Monitor does not create.
- **Audit setup:** SQL Monitor never creates the audit. The Audit history tab shows a script, written for the
  selected database, that a DBA runs once (server audit `HISTORY_AUDIT_NAME`, default `SQL_Monitor_Audit`, plus a
  database audit specification covering every table and procedure). Until then the tab says "not set up" and
  rechecks every 5 minutes. The login needs `VIEW SERVER SECURITY AUDIT` (SQL Server 2022+) or `CONTROL SERVER`.
- **Filters:** date range, free-text search, action, a search over the Who column only, a login-type dropdown
  (domain users / Agent jobs / MAUI services, by the "Core Microsoft SqlClient" app name / other) and a domain-user
  dropdown that shows one login or hides a busy one (e.g. a label-printer account).
- **Export:** "Export…" loads every row matching the filters (newest 20,000 at most), previews it, then downloads
  Excel (all columns, full SQL, plus an "About" sheet with the filters) or a landscape PDF summary (newest 5,000
  rows, long SQL shortened). Files are built in the browser with ExcelJS and jsPDF, loaded only when exporting.
- **"Who" is the SQL login.** For applications and Agent jobs that is a service account, not a person.
- Audit records say who ran what against which object, not the before/after values; those are in the
  `*HistoryT` tables.
- Statement text can contain business data, so treat `history.db` like the database itself.
