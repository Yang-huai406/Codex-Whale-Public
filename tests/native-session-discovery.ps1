param([string]$TempDirectory)
$ErrorActionPreference = 'Stop'
if ($TempDirectory) {
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetFullPath($TempDirectory))
    $env:TEMP = [IO.Path]::GetFullPath($TempDirectory); $env:TMP = $env:TEMP
}
$source = Join-Path (Join-Path $PSScriptRoot '..') 'desktop\WindowApi.cs'
Add-Type -TypeDefinition ([IO.File]::ReadAllText($source))
$flags = [Reflection.BindingFlags]'NonPublic,Static'
$native = [WhaleWindows].GetMethod('ProcessIdToSessionId', $flags)
$current = [Diagnostics.Process]::GetCurrentProcess()
$arguments = [object[]]@([uint32]$current.Id, [uint32]0)
if (!$native.Invoke($null, $arguments) -or $arguments[1] -ne [uint32]$current.SessionId) { throw 'Current native session differs from managed reference.' }
foreach ($invalid in @([uint32]0, [uint32]2147483647)) {
    $arguments = [object[]]@($invalid, [uint32]0)
    if ($native.Invoke($null, $arguments)) { throw 'Invalid process ID unexpectedly accepted.' }
}
$checked = 0
foreach ($candidate in @([Diagnostics.Process]::GetProcessesByName('Codex')) + @([Diagnostics.Process]::GetProcessesByName('ChatGPT'))) {
    try {
        $arguments = [object[]]@([uint32]$candidate.Id, [uint32]0)
        if ($native.Invoke($null, $arguments) -and $arguments[1] -ne [uint32]$candidate.SessionId) { throw 'Candidate native session differs from managed reference.' }
        $checked++
    } finally { $candidate.Dispose() }
}
$roots = @([WhaleWindows].GetMethod('Roots', $flags).Invoke($null, @()))
foreach ($root in $roots) {
    $process = [Diagnostics.Process]::GetProcessById([int]$root)
    try { if ($process.SessionId -ne $current.SessionId) { throw 'Root from another session accepted.' } }
    finally { $process.Dispose() }
}
$current.Dispose()
[pscustomobject]@{ ok = $true; nativeCurrentSession = $true; invalidPidsRejected = 2; candidateSessionsCompared = $checked; sameSessionRoots = $roots.Count } | ConvertTo-Json
