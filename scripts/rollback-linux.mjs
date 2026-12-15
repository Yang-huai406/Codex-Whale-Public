import { restoreLinux, linuxReceiptArgs } from './linux-installation.mjs';
try {
  console.log(JSON.stringify(await restoreLinux({ ...linuxReceiptArgs(process.argv.slice(2)), restartPrevious: true }), null, 2));
} catch (failure) { process.stderr.write(failure.message + '\n'); process.exitCode = 1; }
