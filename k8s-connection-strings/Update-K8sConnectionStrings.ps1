<#
    Update-K8sConnectionStrings.ps1

    Points MAUI services in a Kubernetes namespace at a different SQL Server by
    replacing the connection string in their ConfigMaps.

    HOW TO USE
      1. Edit the SETTINGS block just below (connection string, ConfigMap lists).
      2. Preview (changes nothing):
           UAT          .\Update-K8sConnectionStrings.ps1
           Production   .\Update-K8sConnectionStrings.ps1 -Environment prd
      3. When the preview looks right, apply:
           UAT          .\Update-K8sConnectionStrings.ps1 -Apply
           Production   .\Update-K8sConnectionStrings.ps1 -Environment prd -Apply
         Without -Environment the script always works on UAT, so production
         can only be touched by asking for it by name. A production apply also
         asks you to type the namespace name before it changes anything.

    WHAT IT DOES WITH -Apply
      1. Saves a backup of all ConfigMaps in the namespace.
      2. In each ConfigMap listed in $ConfigMaps, replaces every value that is a
         SQL connection string with $NewConnectionString. Other keys are not touched.
         (The key name does not matter: "ConnectionString", "SecurityConnectionString"
         and the three "ConnectionStrings__..." keys in quality-api-cm are all found.)
      3. Restarts the deployments that use the changed ConfigMaps, because pods only
         read a ConfigMap when they start, and waits for them to come back.

    AUDIT LOG (written on every run, preview included)
      Two files are written to the "logs" folder next to this script ($LogFolder).
      Neither ever contains a password.
        <namespace>-<date>-<time>.log   What this one run did, line by line with times.
        audit.csv                       One row per ConfigMap key and per deployment,
                                        added to on every run. Open it in Excel to see
                                        the full history: who, when, what, old and new
                                        server, and the result.
      Status values
        Changed                         The connection string was replaced.
        Would change                    Preview run: it would be replaced.
        Skipped (already set)           It already has the new value.
        Skipped (no connection string)  The ConfigMap has no connection string in it.
        Skipped (not found)             No ConfigMap with that name in the namespace.
        FAILED                          kubectl reported an error (see the Detail column).
        Restarted (ready)               Deployment restarted and its pods came back.
        Restarted (NOT READY)           Deployment restarted but did not become ready in time.
        Skipped (scaled to 0)           Deployment has no pods; it uses the new value when started.
        Not restarted (setting off)     $RestartDeployments is $false.

    THINGS TO KNOW
      - This file now holds a database password. Do not commit it to git with a
        real password in it.
      - The backup file also contains the password. It is saved outside the git
        repository; delete it when you no longer need it.
      - The next pipeline deploy (uat_build etc.) rewrites the ConfigMap from the
        GitHub variable CONNECTION_STRING_UAT, which puts that service back on the
        old server. Update the GitHub variable too if the change should stick.
      - To switch back: put the old connection string in $NewConnectionString and
        run again, or run:  kubectl apply -f <backup file>  and restart the deployments.
#>

param(
    # Which cluster to work on. Defaults to UAT; production must be named.
    [ValidateSet('uat', 'prd')]
    [string] $Environment = 'uat',

    # Without -Apply the script only previews. With -Apply it makes the change.
    [switch] $Apply
)

# =============================================================================
# SETTINGS - edit these, then run the file
# =============================================================================

# The connection string every listed ConfigMap should use (the same for UAT and production).
# Keep it in single quotes so characters like < $ and + are taken literally.
$NewConnectionString = 'Server=MRA-SQL-MRAPPLE;Database=MrApple;User Id=maui;Password=PUT-PASSWORD-HERE;TrustServerCertificate=true'

# One block per cluster. Each has:
#   KubeConfig  the kubeconfig file from Rancher, saved in the same folder as this script
#   Namespace   the namespace to update
#   ConfigMaps  the ConfigMaps to update. Put a # in front of a line to leave that one alone.
$Environments = @{

    uat = @{
        KubeConfig = 'kubeconfig-uat.yaml'
        Namespace  = 'maui-uat'
        ConfigMaps = @(
            'bin-consignment-api-cm'
            'bins-api-cm'
            'carton-api-cm'
            'caspa-api-cm'
            'cmr-api-cm'
            'edi-api-cm'
            'electronic-binconsignment-api-cm'
            'hq-api-cm'
            'lab-api-cm'
            'localmarket-api-cm'
            'masterfile-api-cm'
            'pallet-api-cm'
            'quality-api-cm'
            'run-api-cm'
            'salesdemand-api-cm'
            'security-api-cm'
            'signalr-cm'
            'sitemasterfile-api-cm'
            'transfer-api-cm'
            'treatments-api-cm'
            'workorder-api-cm'
            'plc-automation-api-cm'

            # Background services: these do work on their own without a user clicking.
            # Remove the # only if you want them writing to the new database too.
            'edi-service-cm'
            'schedulers-service-cm'
        )
    }

    prd = @{
        KubeConfig = 'kubeconfig-prd.yaml'
        Namespace  = 'maui-prod'
        ConfigMaps = @(
            'bin-consignment-api-cm'
            'bins-api-cm'
            'carton-api-cm'
            'caspa-api-cm'
            'cmr-api-cm'
            'edi-api-cm'
            'electronic-binconsignment-api-cm'
            'hq-api-cm'
            'lab-api-cm'
            'localmarket-api-cm'
            'masterfile-api-cm'
            'pallet-api-cm'
            'plc-automation-api-cm'
            'quality-api-cm'
            'run-api-cm'
            'salesdemand-api-cm'
            'security-api-cm'
            'sitemasterfile-api-cm'
            'transfer-api-cm'
            'treatments-api-cm'
            'workorder-api-cm'

            # Background services: these do work on their own without a user clicking.
            'edi-service-cm'
            'schedulers-service-cm'
        )
    }
}

# $true = restart the affected deployments after updating (needed for the change to take effect).
$RestartDeployments = $true

# Where the audit log files are written: a "logs" folder next to this script.
# They never contain a password. The folder is ignored by git.
$LogFolder = Join-Path $PSScriptRoot 'logs'

# Where the ConfigMap backups are written. These DO contain the password.
$BackupFolder = Join-Path $HOME 'k8s-configmap-backups'

# =============================================================================
# END OF SETTINGS - no need to edit below this line
# =============================================================================

$ErrorActionPreference = 'Stop'

# Pick the settings for the environment that was asked for.
$KubeConfig = Join-Path $PSScriptRoot $Environments[$Environment].KubeConfig
$Namespace  = $Environments[$Environment].Namespace
$ConfigMaps = @($Environments[$Environment].ConfigMaps)

# ---------------------------------------------------------------------------
# Audit log set-up
# ---------------------------------------------------------------------------
$runTime  = Get-Date
$runId    = $runTime.ToString('yyyyMMdd-HHmmss')
$mode     = if ($Apply) { 'APPLY' } else { 'PREVIEW' }
$runUser  = [Environment]::UserDomainName + '\' + [Environment]::UserName
$computer = [Environment]::MachineName

New-Item -ItemType Directory -Force -Path $LogFolder | Out-Null
$logFile  = Join-Path $LogFolder ("{0}-{1}.log" -f $Namespace, $runId)
$auditCsv = Join-Path $LogFolder 'audit.csv'

# Rows for audit.csv, collected during the run and written at the end.
$audit = New-Object System.Collections.Generic.List[object]

# Writes a line to the screen and to this run's log file (with a timestamp).
function Write-Log {
    param([string] $Message = '', [string] $Color)
    if ($Color) { Write-Host $Message -ForegroundColor $Color } else { Write-Host $Message }
    Add-Content -Path $logFile -Value ("{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $Message) -Encoding UTF8
}

# Records one audited item (a ConfigMap key or a deployment) and logs it.
function Add-Audit {
    param(
        [string] $Type,          # ConfigMap or Deployment
        [string] $Target,        # its name
        [string] $Key = '',
        [string] $OldServer = '',
        [string] $OldDatabase = '',
        [string] $Status,
        [string] $Detail = ''
    )
    $audit.Add([pscustomobject]@{
        RunId       = $runId
        Time        = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
        User        = $runUser
        Computer    = $computer
        Namespace   = $Namespace
        Mode        = $mode
        Type        = $Type
        Target      = $Target
        Key         = $Key
        OldServer   = $OldServer
        OldDatabase = $OldDatabase
        NewServer   = $newServer
        NewDatabase = $newDatabase
        Status      = $Status
        Detail      = $Detail
    })

    $line = "{0,-31} {1,-10} {2}" -f $Status, $Type, $Target
    if ($Key)       { $line += " [$Key]" }
    if ($OldServer) { $line += "  $OldServer/$OldDatabase -> $newServer/$newDatabase" }
    if ($Detail)    { $line += "  ($Detail)" }

    $color = if     ($Status -match 'FAILED|NOT READY')  { 'Red' }
             elseif ($Status -match 'not found|no connection string') { 'Yellow' }
             elseif ($Status -match '^(Changed|Restarted)')           { 'Green' }
             else   { $null }
    Write-Log $line $color
}

# ---------------------------------------------------------------------------
# kubectl helper
# ---------------------------------------------------------------------------
$kube = $null

# Runs kubectl. Returns its output; throws with kubectl's own error text if it fails.
function Invoke-Kubectl {
    param([string[]] $Arguments)
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'      # so text on stderr does not abort the script
    try     { $raw = & kubectl @kube @Arguments 2>&1; $code = $LASTEXITCODE }
    finally { $ErrorActionPreference = $previous }

    $stdout = @($raw | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] })
    $stderr = @($raw | Where-Object { $_ -is    [System.Management.Automation.ErrorRecord] } | ForEach-Object { "$_" })
    if ($code -ne 0) { throw ("kubectl {0} failed: {1}" -f ($Arguments -join ' '), ($stderr -join ' ').Trim()) }
    $stdout
}

# A value counts as a SQL connection string if it is one line with a server part and a database part.
$serverPattern   = '(?i)\b(Server|Data Source)\s*=\s*([^;]*)'
$databasePattern = '(?i)\b(Database|Initial Catalog)\s*=\s*([^;]*)'
function Test-ConnectionString([string] $Value) {
    $Value -match $serverPattern -and $Value -match $databasePattern -and $Value -notmatch "`n"
}

$newServer   = [regex]::Match($NewConnectionString, $serverPattern).Groups[2].Value.Trim()
$newDatabase = [regex]::Match($NewConnectionString, $databasePattern).Groups[2].Value.Trim()

# ---------------------------------------------------------------------------
# The work itself. Returns $true if everything succeeded.
# ---------------------------------------------------------------------------
function Invoke-Update {
    # ---- checks on the settings ------------------------------------------
    if (-not (Test-Path $KubeConfig)) { throw "Kubeconfig file not found: $KubeConfig  (save it next to this script, or fix the name in `$Environments)" }
    if (-not (Get-Command kubectl -ErrorAction SilentlyContinue)) { throw 'kubectl is not installed or not on the PATH.' }
    if ($ConfigMaps.Count -eq 0) { throw 'The $ConfigMaps list is empty.' }
    if (-not (Test-ConnectionString $NewConnectionString)) {
        throw '$NewConnectionString does not look like a SQL connection string (it needs Server=... and Database=...).'
    }
    if ($Apply -and $NewConnectionString -match 'PUT-PASSWORD-HERE') {
        throw 'Replace PUT-PASSWORD-HERE in $NewConnectionString with the real password before applying.'
    }

    $script:kube = @('--kubeconfig', (Resolve-Path $KubeConfig).Path, '-n', $Namespace)

    # ---- 1. read the ConfigMaps and decide what to do with each ----------
    $allConfigMaps = (Invoke-Kubectl @('get', 'configmap', '-o', 'json') | Out-String | ConvertFrom-Json).items
    $toChange = @()

    foreach ($name in ($ConfigMaps | Select-Object -Unique)) {
        $cm = $allConfigMaps | Where-Object { $_.metadata.name -eq $name }
        if (-not $cm) {
            Add-Audit -Type ConfigMap -Target $name -Status 'Skipped (not found)' -Detail 'check the name in $ConfigMaps'
            continue
        }

        $keys = @()
        if ($cm.data) { $keys = @($cm.data.PSObject.Properties | Where-Object { Test-ConnectionString ([string] $_.Value) }) }
        if ($keys.Count -eq 0) {
            Add-Audit -Type ConfigMap -Target $name -Status 'Skipped (no connection string)'
            continue
        }

        foreach ($key in $keys) {
            $old  = [string] $key.Value
            $item = [pscustomobject]@{
                ConfigMap   = $name
                Key         = $key.Name
                OldServer   = [regex]::Match($old, $serverPattern).Groups[2].Value.Trim()
                OldDatabase = [regex]::Match($old, $databasePattern).Groups[2].Value.Trim()
                Note        = ''
            }
            # Same server and database but the text still differs: say so, or the line looks like a no-op.
            if ($item.OldServer -eq $newServer -and $item.OldDatabase -eq $newDatabase -and $old -cne $NewConnectionString) {
                $item.Note = 'server and database already match; another part of the string differs'
            }

            if ($old -ceq $NewConnectionString) {
                Add-Audit -Type ConfigMap -Target $name -Key $item.Key -OldServer $item.OldServer -OldDatabase $item.OldDatabase -Status 'Skipped (already set)'
            }
            elseif (-not $Apply) {
                Add-Audit -Type ConfigMap -Target $name -Key $item.Key -OldServer $item.OldServer -OldDatabase $item.OldDatabase -Status 'Would change' -Detail $item.Note
            }
            else { $toChange += $item }     # audited below, once we know whether the patch worked
        }
    }

    if (-not $Apply) {
        Write-Log ''
        Write-Log 'PREVIEW only. Nothing was changed. Run again with -Apply to make the change.'
        return $true
    }
    if ($toChange.Count -eq 0) {
        Write-Log ''
        Write-Log 'Nothing to change.'
        return $true
    }

    # ---- production: ask for an explicit confirmation ---------------------
    if ($Environment -eq 'prd') {
        Write-Host ''
        Write-Host "You are about to change $($toChange.Count) connection string(s) in PRODUCTION ($Namespace) and restart the services that use them." -ForegroundColor Yellow
        $answer = Read-Host "Type the namespace name ($Namespace) to continue, or anything else to cancel"
        if ($answer -cne $Namespace) {
            Write-Log ''
            Write-Log 'Cancelled at the confirmation prompt. Nothing was changed.' 'Yellow'
            Add-Audit -Type Run -Target $Namespace -Status 'Cancelled' -Detail 'confirmation not given'
            return $true
        }
        Write-Log "Production change confirmed by $runUser."
    }

    # ---- 2. back up every ConfigMap in the namespace ---------------------
    New-Item -ItemType Directory -Force -Path $BackupFolder | Out-Null
    $backupFile = Join-Path $BackupFolder ("{0}-configmaps-{1}.yaml" -f $Namespace, $runId)
    Invoke-Kubectl @('get', 'configmap', '-o', 'yaml') | Set-Content -Path $backupFile -Encoding UTF8
    Write-Log ''
    Write-Log "Backup saved to: $backupFile   (contains the database password - delete it when no longer needed)"
    Write-Log ''

    # ---- 3. patch the ConfigMaps -----------------------------------------
    $changedMaps = @()
    $patchFile   = Join-Path ([System.IO.Path]::GetTempPath()) ("cm-patch-{0}.json" -f [guid]::NewGuid())
    try {
        foreach ($group in ($toChange | Group-Object ConfigMap)) {
            $data = [ordered]@{}
            foreach ($item in $group.Group) { $data[$item.Key] = $NewConnectionString }

            # A merge patch only replaces the keys listed here; all other keys stay as they are.
            # Written to a file (UTF-8, no BOM) so special characters in the password survive.
            $json = @{ data = $data } | ConvertTo-Json -Depth 5
            [System.IO.File]::WriteAllText($patchFile, $json, (New-Object System.Text.UTF8Encoding($false)))

            $status = 'Changed'; $detail = ''
            try {
                Invoke-Kubectl @('patch', 'configmap', $group.Name, '--type', 'merge', '--patch-file', $patchFile) | Out-Null
                $changedMaps += $group.Name
            }
            catch { $status = 'FAILED'; $detail = $_.Exception.Message }

            foreach ($item in $group.Group) {
                $itemDetail = if ($detail) { $detail } else { $item.Note }
                Add-Audit -Type ConfigMap -Target $item.ConfigMap -Key $item.Key -OldServer $item.OldServer -OldDatabase $item.OldDatabase -Status $status -Detail $itemDetail
            }
        }
    }
    finally {
        # The patch file holds a connection string, so always remove it.
        Remove-Item $patchFile -ErrorAction SilentlyContinue
    }

    # ---- 4. restart the deployments that read the changed ConfigMaps -----
    if ($changedMaps.Count -gt 0) {
        $deployments = (Invoke-Kubectl @('get', 'deployment', '-o', 'json') | Out-String | ConvertFrom-Json).items
        $affected = foreach ($deployment in $deployments) {
            $used = foreach ($container in $deployment.spec.template.spec.containers) {
                $container.envFrom.configMapRef.name
                $container.env.valueFrom.configMapKeyRef.name
            }
            if ($used | Where-Object { $_ -and $changedMaps -contains $_ }) { $deployment }
        }

        Write-Log ''
        $waiting = @()
        foreach ($deployment in $affected) {
            $name = $deployment.metadata.name
            if (-not $RestartDeployments) {
                Add-Audit -Type Deployment -Target $name -Status 'Not restarted (setting off)' -Detail 'pods still use the old value'
            }
            elseif ($deployment.spec.replicas -eq 0) {
                Add-Audit -Type Deployment -Target $name -Status 'Skipped (scaled to 0)' -Detail 'uses the new value when started'
            }
            else {
                try {
                    Invoke-Kubectl @('rollout', 'restart', "deployment/$name") | Out-Null
                    $waiting += $name
                }
                catch { Add-Audit -Type Deployment -Target $name -Status 'FAILED' -Detail $_.Exception.Message }
            }
        }

        if ($waiting.Count -gt 0) {
            Write-Log "Restart requested for $($waiting.Count) deployment(s). Waiting for the pods to come back..."
            foreach ($name in $waiting) {
                try {
                    Invoke-Kubectl @('rollout', 'status', "deployment/$name", '--timeout=180s') | Out-Null
                    Add-Audit -Type Deployment -Target $name -Status 'Restarted (ready)'
                }
                catch {
                    Add-Audit -Type Deployment -Target $name -Status 'Restarted (NOT READY)' -Detail "check: kubectl -n $Namespace logs deployment/$name"
                }
            }
        }
    }

    $bad = @($audit | Where-Object { $_.Status -match 'FAILED|NOT READY' })
    if ($bad.Count -gt 0) {
        Write-Log ''
        Write-Log "To undo everything: kubectl --kubeconfig `"$KubeConfig`" apply -f `"$backupFile`"   (then restart the deployments)" 'Yellow'
        return $false
    }
    return $true
}

# ---------------------------------------------------------------------------
# Run it, and always finish the audit log - even if something goes wrong
# ---------------------------------------------------------------------------
Write-Log "Run id    : $runId"
Write-Log "Run by    : $runUser on $computer"
Write-Log "Target    : $($Environment.ToUpper())  (namespace $Namespace)"
Write-Log "New value : Server=$newServer; Database=$newDatabase   (password not logged)"
Write-Log "Mode      : $(if ($Apply) { 'APPLY (changes will be made)' } else { 'PREVIEW (nothing will be changed)' })"
Write-Log "Listed    : $($ConfigMaps.Count) ConfigMap(s)"
Write-Log ''

$ok = $false
try {
    $ok = Invoke-Update
}
catch {
    Write-Log ''
    Write-Log "STOPPED WITH AN ERROR: $($_.Exception.Message)" 'Red'
    Add-Audit -Type Run -Target $Namespace -Status 'FAILED' -Detail $_.Exception.Message
}
finally {
    # Summary: how many items ended in each status.
    Write-Log ''
    Write-Log 'Summary'
    foreach ($group in ($audit | Group-Object Status | Sort-Object Name)) {
        Write-Log ("  {0,3}  {1}" -f $group.Count, $group.Name)
    }

    # Add this run's rows to the running history.
    if ($audit.Count -gt 0) {
        $audit | Export-Csv -Path $auditCsv -Append -NoTypeInformation -Encoding UTF8
    }

    Write-Log ''
    Write-Log "Result    : $(if ($ok) { 'OK' } else { 'FINISHED WITH PROBLEMS - see the lines marked FAILED / NOT READY above' })" $(if ($ok) { 'Green' } else { 'Red' })
    Write-Host ''
    Write-Host "Log file  : $logFile"
    Write-Host "Audit CSV : $auditCsv"
}

if (-not $ok) { exit 1 }
