import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

test('the production C# verification deadline survives continuous unverified requests', { skip: process.platform !== 'win32' }, () => {
  const source = fs.readFileSync(new URL('../desktop/SurfaceGuard.cs', import.meta.url)).toString('base64');
  const script = `$ErrorActionPreference='Stop'
try {
Add-Type -TypeDefinition ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${source}'))) -ReferencedAssemblies 'System.Web.Extensions','System','System.Core'
$budget=[WhaleSurfaceVerificationBudget]::new()
$budget.Begin(1000)
$budget.Observe(1000,$true)
for($at=1016;$at -lt 2000;$at+=16){$budget.Observe($at,$false);if($budget.Expired($at)){throw 'Short frame race revoked too soon'}}
$budget.Observe(2000,$false)
if(!$budget.Expired(2000)){throw 'Continuous unverified animation evaded deadline'}
for($at=2001;$at -lt 10000;$at+=16){$budget.Observe($at,$false);if(!$budget.Expired($at)){throw 'New unverified requests reset deadline'}}
$budget.Observe(10000,$true)
if($budget.Expired(10000)){throw 'A real verified recovery did not reset deadline'}
for($at=10000;$at -lt 20000;$at+=40){$budget.Observe($at,$true);if($budget.Expired($at)){throw 'Healthy animation was revoked'}}
$cold=[WhaleSurfaceVerificationBudget]::new()
$cold.Begin(1)
for($at=17;$at -lt 1001;$at+=16){$cold.Observe($at,$false)}
if(!$cold.Expired(1001)){throw 'Never-verified startup escaped deadline'}
if(![WhaleSurfaceGeometry]::Matches(2797,1599,168)){throw '175 percent legal client quantization rejected'}
if([WhaleSurfaceGeometry]::Matches(2750,1599,168)){throw 'Material viewport mismatch accepted'}
if([WhaleSurfaceGeometry]::Matches(2797,1599,0)){throw 'Unknown native DPI accepted'}
foreach($dpi in @(96,120,144,168,192,240,288)) {
    $scale=[single]($dpi/96.0)
    for($px=16;$px -le 4096;$px++) {
        $dip=[long][Math]::Ceiling([single]($px*[single](1.0/$scale)))
        if(![WhaleSurfaceGeometry]::Matches($px,$dip,$dpi)){throw ('Quantization matrix failed at '+$dpi+' dpi / '+$px+' pixels')}
    }
}
$revision=[WhaleSurfaceViewportRevision]::new()
$initial=$revision.Observe('instance',123,$true,144,2379,1412)
for($step=0;$step -lt 600;$step++){if($revision.Observe('instance',123,$true,144,2379,1412) -ne $initial){throw 'Translation created a viewport revision'}}
if($revision.Observe('instance',123,$true,168,2775,1648) -le $initial){throw 'DPI transition did not create a viewport revision'}
if($revision.Observe('instance',456,$false,0,0,0) -le $initial+1){throw 'Unknown/replaced HWND did not invalidate viewport'}
'native budget assertions passed'
} catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }

`;
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const result = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', '-'], { input: script, encoding: 'utf8', windowsHide: true, timeout: 30000 });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  assert.match(result.stdout, /native budget assertions passed/);
});

test('production native logical geometry and sample batches protect harmless jitter without mixing generations', { skip: process.platform !== 'win32' }, () => {
  const source = fs.readFileSync(new URL('../desktop/SurfaceGuard.cs', import.meta.url)).toString('base64');
  const script = `$ErrorActionPreference='Stop'
try {
Add-Type -TypeDefinition ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${source}'))) -ReferencedAssemblies 'System.Web.Extensions','System','System.Core'
foreach($width in @(1646,1647)) {
  if(![WhaleSurfaceGeometry]::LogicalMatches($true,$true,144,144,144,$width,1254,1647,1254,1098,836)){throw 'Harmless raw quantization lost logical geometry'}
}
if([WhaleSurfaceGeometry]::LogicalMatches($false,$true,144,144,144,1647,1254,1647,1254,1098,836)){throw 'Unknown geometry granted logical proof'}
if([WhaleSurfaceGeometry]::LogicalMatches($true,$false,144,144,144,1647,1254,1647,1254,1098,836)){throw 'Unstable second read granted logical proof'}
if([WhaleSurfaceGeometry]::LogicalMatches($true,$true,144,168,144,1647,1254,1647,1254,1098,836)){throw 'Changed DPI granted logical proof'}
if([WhaleSurfaceGeometry]::LogicalMatches($true,$true,144,144,144,1600,1254,1647,1254,1098,836)){throw 'Material geometry mismatch granted logical proof'}
if([WhaleSurfaceGeometry]::LogicalMatches($true,$true,144,144,144,1647,1254,1700,1254,1098,836)){throw 'Material second read granted logical proof'}
$viewport=[Collections.Generic.Dictionary[string,object]]::new();$viewport['instance']='fixture';$viewport['handle']='123';$viewport['sampledAt']=1000;$viewport['revision']=2
$report=[Collections.Generic.Dictionary[string,object]]::new();$report['instance']='fixture';$report['handle']='123';$report['sampledAt']=1000;$report['observedViewportRevision']=2;$report['regionVerified']=$true
$batch=[WhaleSurfaceSampleBatch]::Create(7,1001,$viewport,$report)
if($batch['generation'] -ne 7 -or !$batch['report']){throw 'Completed batch lost matching proof'}
$report['sampledAt']=999
if($batch['report']['sampledAt'] -ne 1000){throw 'Published batch changed through its input alias'}
if([WhaleSurfaceSampleBatch]::Create(8,1002,$viewport,$report)['report']){throw 'Split native sample time retained proof'}
$report['sampledAt']=1000;$report['observedViewportRevision']=1
if([WhaleSurfaceSampleBatch]::Create(9,1003,$viewport,$report)['report']){throw 'Split native revision retained proof'}
if([WhaleSurfaceSampleBatch]::Create(10,1004,$null,$report)['report']){throw 'Missing viewport retained proof'}
$budget=[WhaleSurfaceVerificationBudget]::new();$budget.Begin(1)
for($at=1;$at -lt 10001;$at+=25){$budget.Observe($at,$true);if($budget.Expired($at)){throw 'Continuous complete logical proof was quarantined'}}
'native batch and logical assertions passed'
} catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }

`;
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const result = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', '-'], { input: script, encoding: 'utf8', windowsHide: true, timeout: 30000 });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  assert.match(result.stdout, /native batch and logical assertions passed/);
});
