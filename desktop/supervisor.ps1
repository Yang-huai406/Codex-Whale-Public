param([string]$DataDir, [switch]$Probe, [switch]$Stop, [switch]$Hit, [int]$X, [int]$Y)
$ErrorActionPreference = 'Stop'
if (!$DataDir) { $whaleCodex = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $env:USERPROFILE '.codex' }; $DataDir = if ($env:WHALE_HOME) { $env:WHALE_HOME } else { Join-Path $whaleCodex 'whale-widget' } }
$DataDir = [IO.Path]::GetFullPath($DataDir)
$whaleHasher = [Security.Cryptography.SHA256]::Create()
$whaleHash = [BitConverter]::ToString($whaleHasher.ComputeHash([Text.Encoding]::UTF8.GetBytes($DataDir.ToLowerInvariant()))).Replace('-', '').Substring(0,24)
$whaleHasher.Dispose()
$whaleStopName = 'Local\CodexWhaleStop-' + $whaleHash
if ($Stop) { try { $whaleSignal = [Threading.EventWaitHandle]::OpenExisting($whaleStopName); [void]$whaleSignal.Set(); $whaleSignal.Dispose() } catch [Threading.WaitHandleCannotBeOpenedException] { }; return }
Add-Type -TypeDefinition (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'WindowApi.cs') -Raw)
if ($Probe) { [WhaleWindows]::Probe() | ConvertTo-Json -Depth 5 -Compress; return }
if ($Hit) { [WhaleWindows]::Hit($X, $Y) | ConvertTo-Json -Compress; return }
Add-Type -TypeDefinition (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'WindowDiagnostics.cs') -Raw)
Add-Type -TypeDefinition (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'WindowStacking.cs') -Raw)
Add-Type -TypeDefinition (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'SurfaceGuard.cs') -Raw) -ReferencedAssemblies 'System.Web.Extensions','System','System.Core'
[WhaleWindows]::DetachConsole()
$whaleFresh = $false
$whaleMutex = [Threading.Mutex]::new($true, ('Local\CodexWhaleWatch-' + $whaleHash), [ref]$whaleFresh)
if (!$whaleFresh) { $whaleMutex.Dispose(); return }
$whaleStop = [Threading.EventWaitHandle]::new($false, [Threading.EventResetMode]::ManualReset, $whaleStopName)
[void]$whaleStop.Reset()
$whaleChild = $null; $whaleSurface = $null; $whaleErrors = $null; $whaleLastSurface = ''; $whaleLastDiagnostics = $null
$whaleLastLaunch = [DateTime]::MinValue; $whaleHeartbeat = [DateTime]::MinValue; $whaleLastMessage = ''; $whaleOverlay = '0'; $whaleOwner = '0'
$whaleSequence = 0
$whaleStateFile = Join-Path $DataDir 'supervisor-state.json'
$whaleParentPid = (Get-CimInstance Win32_Process -Filter ('ProcessId=' + $PID)).ParentProcessId
@{ pid=$PID; parentPid=$whaleParentPid; consoleAttached=[WhaleWindows]::HasConsole(); startedAt=[DateTime]::UtcNow.ToString('o'); host='PowerShell' } | ConvertTo-Json | Set-Content -LiteralPath $whaleStateFile -Encoding utf8
function Read-WhaleJson([string]$File) { try { if (Test-Path -LiteralPath $File) { Get-Content -LiteralPath $File -Raw | ConvertFrom-Json } else { @{} } } catch { @{} } }
function Send-WhaleHost($State) {
    $whalePipeClient = $null; $whaleWriter = $null; $whaleReader = $null
    try {
        $whaleRuntime = Read-WhaleJson (Join-Path $DataDir 'runtime.json')
        if ($whaleRuntime.transport -ne 'local-ipc' -or !$whaleRuntime.pipe.StartsWith('\\.\pipe\codex-whale-') -or $whaleRuntime.pid -ne $whaleChild.Id) { return $false }
        $whalePipeName=$whaleRuntime.pipe.Substring(9)
        $whalePipeClient=[IO.Pipes.NamedPipeClientStream]::new('.', $whalePipeName, [IO.Pipes.PipeDirection]::InOut, [IO.Pipes.PipeOptions]::Asynchronous)
        $whalePipeClient.Connect(300)
        $whaleWriter=[IO.StreamWriter]::new($whalePipeClient, [Text.UTF8Encoding]::new($false), 4096, $true)
        $whaleWriter.AutoFlush=$true
        $whalePacket=@{ token=$whaleRuntime.token; route='/internal/host'; method='POST'; body=$State } | ConvertTo-Json -Depth 8 -Compress
        $whaleWriter.WriteLine($whalePacket)
        $whaleReader=[IO.StreamReader]::new($whalePipeClient, [Text.UTF8Encoding]::new($false), $false, 4096, $true)
        $whaleReply=$whaleReader.ReadLineAsync()
        if (!$whaleReply.Wait(1500)) { return $false }
        return $true
    } catch { return $false }
    finally { if ($whaleWriter) { $whaleWriter.Dispose() }; if ($whaleReader) { $whaleReader.Dispose() }; if ($whalePipeClient) { $whalePipeClient.Dispose() } }
}
$whaleFatal = $false
$whaleStackAttempts = 0; $whaleStackRepairs = 0; $whaleLastStackAttempt = [DateTime]::MinValue
try {
    while (!$whaleStop.WaitOne(100)) {
        $whaleNow = [DateTime]::UtcNow
        $whaleState = [WhaleWindows]::Probe()
        $whaleConfig = Read-WhaleJson (Join-Path $DataDir 'follow-config.json')
        $whaleStandalone = $whaleConfig.mode -eq 'standalone'
        $whaleState['mode'] = if ($whaleStandalone) { 'standalone' } else { 'follow-codex' }
        if ($whaleStandalone -and $whaleOwner -ne '0') { [WhaleWindows]::Detach([long]$whaleOverlay); $whaleOwner='0' }
        $whalePause = Read-WhaleJson (Join-Path $DataDir 'pause-until-host-exit.json')
        if (!$whaleState.hostAlive -and !$whalePause.pauseAll) { Remove-Item -LiteralPath (Join-Path $DataDir 'pause-until-host-exit.json') -ErrorAction SilentlyContinue }
        if ($whaleChild -and $whaleChild.HasExited) { [WhaleWindows]::StopFollowing(); if ($whaleSurface) { $whaleSurface.Dispose(); $whaleSurface=$null }; $whaleChild.Dispose(); $whaleChild = $null; $whaleOverlay='0'; $whaleOwner='0'; $whaleLastMessage=''; $whaleLastSurface='' }
        if (!$whaleChild -and ($whaleState.hostAlive -or $whaleStandalone) -and ($whaleNow - $whaleLastLaunch).TotalSeconds -gt 4) {
            $whaleConfig = Read-WhaleJson (Join-Path $DataDir 'follow-config.json')
            $whalePause = Read-WhaleJson (Join-Path $DataDir 'pause-until-host-exit.json')
            if ($whaleConfig.enabled -eq $false -or $whalePause.pauseAll -eq $true -or ($whaleState.hostAlive -and [string]$whalePause.hostPid -eq [string]$whaleState.hostPid)) { continue }
            if (!(Test-Path -LiteralPath $whaleConfig.electronPath)) { throw 'Desktop runtime is missing.' }
            $whaleMain = Join-Path $whaleConfig.pluginRoot 'desktop\main.cjs'
            $whaleStart = [Diagnostics.ProcessStartInfo]::new()
            $whaleStart.FileName = $whaleConfig.electronPath
            $whaleStart.Arguments = '"' + $whaleMain + '" "--whale-data=' + $DataDir + '" --supervised'
            $whaleStart.WorkingDirectory = $whaleConfig.pluginRoot
            $whaleStart.UseShellExecute=$false; $whaleStart.CreateNoWindow=$true
            $whaleStart.RedirectStandardInput=$true; $whaleStart.RedirectStandardOutput=$true; $whaleStart.RedirectStandardError=$true
            $whaleStart.EnvironmentVariables.Remove('ELECTRON_RUN_AS_NODE')
            $whaleStart.EnvironmentVariables['WHALE_INITIAL_HOST'] = ($whaleState | ConvertTo-Json -Depth 5 -Compress)
            $whaleStart.EnvironmentVariables['WHALE_LAUNCH_TIME'] = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds().ToString()
            $whaleStart.EnvironmentVariables['WHALE_SUPERVISOR_PID'] = [string]$PID
            $whaleChild = [Diagnostics.Process]::new(); $whaleChild.StartInfo=$whaleStart
            [void]$whaleChild.Start(); $whaleLastLaunch=$whaleNow
            $whaleSurface=[WhaleSurfaceGuard]::new($whaleChild); $whaleErrors=$whaleChild.StandardError.ReadToEndAsync()
        }
        if ($whaleChild) {
            $whaleCurrentOverlay=[string]$whaleSurface.OverlayHandle
            if ($whaleCurrentOverlay -ne '0' -and $whaleOverlay -ne $whaleCurrentOverlay) { $whaleOverlay=$whaleCurrentOverlay; $whaleTransitionsDisabled=[WhaleWindows]::ConfigureOverlay([long]$whaleOverlay) }
            $whaleSurfaceBatch=$whaleSurface.Snapshot
            $whaleSurfaceReport=$whaleSurfaceBatch.report
            $whaleSurfaceViewport=$whaleSurfaceBatch.viewport
            $whaleState['surfaceBatch']=$whaleSurfaceBatch
            $whaleSurfaceKey=@($whaleSurfaceViewport.instance,$whaleSurfaceViewport.handle,$whaleSurfaceViewport.revision,$whaleSurfaceReport.instance,$whaleSurfaceReport.epoch,$whaleSurfaceReport.sequence,$whaleSurfaceReport.ok,$whaleSurfaceReport.reason,$whaleSurfaceReport.regionVerified,$whaleSurfaceReport.logicalVerified,$whaleSurfaceReport.revocations) -join '|'
            if (!$whaleStandalone -and $whaleOverlay -ne '0' -and $whaleState.window -ne '0' -and $whaleOwner -ne $whaleState.window) {
                if ([WhaleWindows]::Attach([long]$whaleOverlay, [long]$whaleState.window)) { $whaleOwner=[string]$whaleState.window }
            }
            $whaleState['windowTransitionsDisabled'] = $whaleTransitionsDisabled
            $whaleState['widgetVisible'] = [WhaleWindows]::WidgetVisible([long]$whaleOverlay)
            $whaleState['attached'] = ($whaleOwner -ne '0' -and $whaleOwner -eq $whaleState.window)
            $whaleState['nativeFollowing'] = [WhaleWindows]::IsFollowing()
            $whaleState['visibilityRevision'] = [WhaleWindows]::VisibilityRevision()
            if ($whaleLastDiagnostics) { $whaleState['visualDiagnostics']=$whaleLastDiagnostics }
            $whaleState['stackRepairRequests']=$whaleStackRepairs
            # Bounds belong to the native follower. Only lifecycle changes and
            # a one-second heartbeat use IPC/disk; there is no per-move I/O.
            $whaleMessage = if ($whaleState.nativeFollowing) { @($whaleState.mode,$whaleState.mouseButtons,$whaleState.hostAlive,$whaleState.hostPid,$whaleState.window,$whaleState.visible,$whaleState.modal,$whaleState.widgetVisible,$whaleState.visibilityRevision,$whaleState.attached,$whaleState.dpi,$whaleState.bounds.width,$whaleState.bounds.height,'native') -join '|' } else {
                $whaleStableState=@{}
                foreach($whaleStateKey in $whaleState.Keys) { if ($whaleStateKey -notin @('surfaceBatch','mouseSampleAt','visualDiagnostics','stackRepairRequests')) { $whaleStableState[$whaleStateKey]=$whaleState[$whaleStateKey] } }
                $whaleStableState | ConvertTo-Json -Depth 5 -Compress
            }
            $whalePersistHost = $whaleMessage -ne $whaleLastMessage -or ($whaleNow - $whaleHeartbeat).TotalSeconds -ge 1
            if ($whalePersistHost -or $whaleSurfaceKey -ne $whaleLastSurface) {
                try {
                    # Deliver completed native proof before expensive window
                    # diagnostics or persistence can delay renderer ACKs.
                    $whaleSequence++; $whaleState['serial'] = $whaleSequence
                    if (!(Send-WhaleHost $whaleState)) { continue }
                    $whaleLastSurface=$whaleSurfaceKey
                    if (!$whalePersistHost) { continue }
                    $whaleState['visualDiagnostics'] = [WhaleWindowDiagnostics]::Snapshot([long]$whaleOverlay, [long]$whaleState.window)
                    $whaleLastDiagnostics=$whaleState.visualDiagnostics
                    # Capture evidence first. Correct only a verified owned
                    # window below its foreground host, with bounded retries.
                    if ($whaleState.visualDiagnostics.aboveHost) { $whaleStackAttempts = 0 }
                    if (!$whaleStandalone -and $whaleState.visualDiagnostics.orderKnown -and !$whaleState.visualDiagnostics.aboveHost -and $whaleStackAttempts -lt 3 -and ($whaleNow - $whaleLastStackAttempt).TotalSeconds -ge 2) {
                        if ([WhaleWindowStacking]::Repair([long]$whaleOverlay,$whaleChild.Id,[long]$whaleState.window,[int]$whaleState.hostPid)) {
                            $whaleStackAttempts++; $whaleStackRepairs++; $whaleLastStackAttempt=$whaleNow
                        }
                    }
                    $whaleState['stackRepairRequests'] = $whaleStackRepairs
                    # Animation ACKs stay in IPC. Diagnostic disk writes remain
                    # limited to lifecycle changes and the one-second heartbeat.
                    @{ childPid=$whaleChild.Id; state=$whaleState; native=[WhaleWindows]::FollowMetrics(); at=$whaleNow.ToString('o') } | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $DataDir 'follow-state.json') -Encoding utf8
                    $whaleLastMessage=$whaleMessage; $whaleHeartbeat=$whaleNow
                } catch { @{ message=$_.Exception.Message; at=$whaleNow.ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $DataDir 'follow-input-error.json') -Encoding utf8 }
            }
        }
    }
} catch {
    $whaleFatal = $true
    @{ message=$_.Exception.Message; at=[DateTime]::UtcNow.ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $DataDir 'supervisor-error.json') -Encoding utf8
} finally {
    [WhaleWindows]::StopFollowing()
    if ($whaleChild) {
        try { [void](Send-WhaleHost @{hostAlive=$false;monitorExit=$true}); $whaleChild.StandardInput.Close(); [void]$whaleChild.WaitForExit(7000) } catch { }
        if ($whaleSurface) { $whaleSurface.Dispose() }
        $whaleChild.Dispose()
    }
    Remove-Item -LiteralPath $whaleStateFile -ErrorAction SilentlyContinue
    $whaleStop.Dispose(); $whaleMutex.Dispose()
}
if ($whaleFatal) { exit 1 }
