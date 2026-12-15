param(
    [Parameter(Mandatory=$true)][string]$OutputDirectory,
    [Parameter(Mandatory=$true)][string]$ElectronPath,
    [ValidateSet('surface','subscription')][string]$Fixture='surface',
    [int]$TimeoutSeconds=180
)
$ErrorActionPreference='Stop'
$source=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$output=[IO.Path]::GetFullPath($OutputDirectory)
$data=Join-Path $output 'data'
$null=New-Item -ItemType Directory -Path $output,$data,(Join-Path $output 'temp') -Force
$env:TEMP=Join-Path $output 'temp';$env:TMP=$env:TEMP
Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $source 'desktop/SurfaceGuard.cs'))) -ReferencedAssemblies 'System.Web.Extensions','System','System.Core'
# This test mover refuses every HWND except the explicitly launched fixture's.
# It never finds, attaches to, activates, or changes the user's Codex window.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class WhaleFixtureMove {
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left,Top,Right,Bottom; }
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect r);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int height,uint flags);
    static IntPtr Owned(long value,int expectedPid) { var h=new IntPtr(value);uint pid;if(GetWindowThreadProcessId(h,out pid)==0||pid!=expectedPid)throw new InvalidOperationException("Not the isolated fixture");return h; }
    public static Rect Bounds(long value,int pid) { Rect r;if(!GetWindowRect(Owned(value,pid),out r))throw new InvalidOperationException("Fixture has no bounds");return r; }
    public static void Move(long value,int pid,int x,int y) { if(!SetWindowPos(Owned(value,pid),IntPtr.Zero,x,y,0,0,0x4015))throw new InvalidOperationException("Fixture move failed"); }
}
'@
$start=[Diagnostics.ProcessStartInfo]::new()
$start.FileName=[IO.Path]::GetFullPath($ElectronPath)
$start.Arguments='"'+(Join-Path $source 'desktop/main.cjs')+'" "--whale-data='+$data+'"'
$start.WorkingDirectory=$source
$start.UseShellExecute=$false;$start.CreateNoWindow=$true;$start.RedirectStandardOutput=$true;$start.RedirectStandardError=$true
$start.EnvironmentVariables.Remove('ELECTRON_RUN_AS_NODE')
$start.EnvironmentVariables['WHALE_DESKTOP_TEST']='1'
$start.EnvironmentVariables['WHALE_NATIVE_SURFACE_GUARD']='1'
$fixtureVariable=if($Fixture -eq 'subscription'){'WHALE_SUBSCRIPTION_UI_TEST'}else{'WHALE_SURFACE_GUARD_TEST'}
$start.EnvironmentVariables[$fixtureVariable]='1'
$start.EnvironmentVariables['WHALE_DESKTOP_VERIFY_DIR']=$output
$start.EnvironmentVariables['WHALE_NATIVE_MOVE_FIXTURE']='1'
$child=[Diagnostics.Process]::new();$child.StartInfo=$start;[void]$child.Start()
$errors=$child.StandardError.ReadToEndAsync();$monitor=[WhaleSurfaceGuard]::new($child)
$serial=0;$started=[DateTime]::UtcNow;$last='';$lastSend=[DateTime]::MinValue
$reports=[Collections.Generic.List[object]]::new()
$moveId='';$moveActive=$false;$moveStep=0;$moveBounds=$null;$moveDue=[DateTime]::MinValue
try {
    while(!$child.HasExited -and ([DateTime]::UtcNow-$started).TotalSeconds -lt $TimeoutSeconds) {
        Start-Sleep -Milliseconds 15
        $batch=$monitor.Snapshot;$packet=$batch.report;$viewport=$batch.viewport
        $key=@($viewport.revision,$packet.epoch,$packet.sequence,$packet.ok,$packet.reason,$packet.regionVerified,$packet.logicalVerified,$packet.revocations) -join '|'
        if($key -ne $last){$last=$key;$reports.Add(@{at=[DateTime]::UtcNow.ToString('o');generation=$batch.generation;viewport=$viewport;report=$packet})}
        $moveRequest=Join-Path $output 'move-request.json'
        if(!$moveActive -and (Test-Path -LiteralPath $moveRequest)) {
            $request=Get-Content -LiteralPath $moveRequest -Raw|ConvertFrom-Json
            if($request.id -and $request.id -ne $moveId -and $viewport.valid) {
                $moveId=[string]$request.id;$moveStep=0;$moveActive=$true
                $moveBounds=[WhaleFixtureMove]::Bounds($monitor.OverlayHandle,$child.Id)
                $moveDue=[DateTime]::UtcNow
            }
        }
        if($moveActive -and [DateTime]::UtcNow -ge $moveDue) {
            if($moveStep -lt 120) {
                [WhaleFixtureMove]::Move($monitor.OverlayHandle,$child.Id,($moveBounds.Left+($moveStep%60)),($moveBounds.Top+[int][Math]::Floor($moveStep/4)))
                $moveStep++;$moveDue=[DateTime]::UtcNow.AddMilliseconds(25)
            } else {
                [WhaleFixtureMove]::Move($monitor.OverlayHandle,$child.Id,$moveBounds.Left,$moveBounds.Top)
                $moveActive=$false
                @{id=$moveId;steps=$moveStep;nativeDpi=$viewport.dpi;pixelWidth=$viewport.pixelWidth;pixelHeight=$viewport.pixelHeight}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $output 'move-result.json') -Encoding UTF8
            }
        }
        if(([DateTime]::UtcNow-$lastSend).TotalMilliseconds -lt 70){continue}
        $runtime=Join-Path $data 'runtime.json';if(!(Test-Path -LiteralPath $runtime)){continue}
        $pipe=$null;$writer=$null;$reader=$null
        try {
            $r=Get-Content -LiteralPath $runtime -Raw|ConvertFrom-Json
            if($r.pid -ne $child.Id -or !$r.pipe.StartsWith('\\.\pipe\codex-whale-')){throw 'Fixture identity mismatch'}
            $serial++
            # No host bounds/DPI guesses: the native viewport packet describes
            # this fixture's actual HWND, including changes without JS resize.
            $state=@{serial=$serial;hostAlive=$true;hostPid=123456;window='0';visible=$true;attached=$true;nativeFollowing=$true;mode='follow-codex';surfaceBatch=$batch}
            $pipe=[IO.Pipes.NamedPipeClientStream]::new('.',$r.pipe.Substring(9),[IO.Pipes.PipeDirection]::InOut,[IO.Pipes.PipeOptions]::Asynchronous);$pipe.Connect(200)
            $writer=[IO.StreamWriter]::new($pipe,[Text.UTF8Encoding]::new($false),4096,$true);$writer.AutoFlush=$true
            $writer.WriteLine((@{token=$r.token;route='/internal/host';method='POST';body=$state}|ConvertTo-Json -Depth 12 -Compress))
            $reader=[IO.StreamReader]::new($pipe,[Text.UTF8Encoding]::new($false),$false,4096,$true);$reply=$reader.ReadLineAsync();[void]$reply.Wait(1000)
            $lastSend=[DateTime]::UtcNow
        } catch {if($child.HasExited){break}}
        finally {if($writer){$writer.Dispose()};if($reader){$reader.Dispose()};if($pipe){$pipe.Dispose()}}
    }
    if(!$child.HasExited){$child.Kill();throw 'Isolated fixture timeout'}
    $child.WaitForExit()
    $resultName=if($Fixture -eq 'subscription'){'subscription-ui.json'}else{'surface-native.json'}
        $result=Get-Content -LiteralPath (Join-Path $output $resultName) -Raw -Encoding UTF8|ConvertFrom-Json
    if(!$result.ok){throw $result.error}
    $result.checks|ConvertTo-Json -Depth 8
} finally {
    $monitor.Dispose()
    if(!$child.HasExited){$child.Kill();$child.WaitForExit()}
    [IO.File]::WriteAllText((Join-Path $output 'stderr.txt'),$errors.GetAwaiter().GetResult())
    $reports|ConvertTo-Json -Depth 12|Set-Content -LiteralPath (Join-Path $output 'native-observations.json') -Encoding UTF8
    $child.Dispose()
}
