import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_HOME } from '../runtime/paths.mjs';
import { startLinux } from '../runtime/linux-service.mjs';
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length && (args.length !== 2 || args[0] !== '--data-dir' || !path.isAbsolute(args[1]))) throw new Error('Usage: node scripts/launch-linux.mjs [--data-dir <absolute directory>]');
    console.log(JSON.stringify(await startLinux(args[1] || DATA_HOME), null, 2));
  } catch (failure) { process.stderr.write(failure.message + '\n'); process.exitCode = 1; }
}
