import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installLinux, inspectLinux } from './linux-installation.mjs';
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    for (const flag of process.argv.slice(2)) if (!['--check', '--autostart'].includes(flag)) throw new Error('Usage: node scripts/install-linux.mjs [--check] [--autostart]');
    if (process.argv.includes('--check')) console.log(JSON.stringify(inspectLinux(), null, 2));
    else await installLinux({ autostart: process.argv.includes('--autostart') });
  } catch (failure) { process.stderr.write(failure.message + '\n'); process.exitCode = 1; }
}
