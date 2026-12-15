import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectLinux } from './linux-installation.mjs';
import { linuxStatus } from '../runtime/linux-service.mjs';
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify({ ...inspectLinux({ requireRuntime: true }), service: await linuxStatus() }, null, 2)); }
  catch (failure) { process.stderr.write(failure.message + '\n'); process.exitCode = 1; }
}
