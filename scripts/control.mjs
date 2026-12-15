import { ensureService, serviceRequest, launchDesktop, desktopStatus, stopDesktop, restartDesktop } from '../runtime/process.mjs';
import { DATA_HOME } from '../runtime/paths.mjs';

const command = process.argv[2] || 'open';
try {
  let result;
  if (command === 'open') result = await launchDesktop();
  else if (command === 'desktop') result = await launchDesktop({ mode: 'standalone' });
  else if (command === 'follow') result = await launchDesktop({ mode: 'follow-codex' });
  else if (command === 'reset-position') { await ensureService(); result = await serviceRequest('/api/reset-position', {method:'POST',body:{}}); }
  else if (command === 'balance') result = await serviceRequest('/dsh-whale/balance.json' + (process.argv.includes('--refresh') ? '?refresh=1' : ''));
  else if (command === 'usage') result = await serviceRequest('/dsh-whale/usage-records.json');
  else if (command === 'status') result = await desktopStatus(DATA_HOME);
  else if (command === 'stop') result = await stopDesktop(DATA_HOME);
  else if (command === 'restart') result = await restartDesktop(DATA_HOME);
  else throw new Error('支持 open、desktop、follow、reset-position、balance、usage、status、stop、restart（Linux）');
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  if (result.ok === false) process.exitCode = 1;
} catch (error) { process.stderr.write(error.message + '\n'); process.exitCode = 1; }
