import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DATA_HOME } from '../runtime/paths.mjs';
import { pipeName, socketResponds } from '../runtime/bridge.mjs';
import { SHARED_BUBBLE_FILE, MAX_BUBBLE_BYTES, validateSharedBubble, bubbleView } from '../lib/bubble-config.mjs';
import { readResourceJson, atomicResourceWrite } from '../lib/resource-store.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 24);
function plainFile(file, fileSystem) {
  try {
    const stat = fileSystem.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('气泡回滚路径必须是普通文件');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
export function exportLegacyBubbles(dataDir, { check = false, fs: fileSystem = fs } = {}) {
  const root = path.resolve(dataDir), shared = path.join(root, SHARED_BUBBLE_FILE);
  const config = readResourceJson(shared, null, value => { validateSharedBubble(value); return true; }, { fs: fileSystem, maxBytes: MAX_BUBBLE_BYTES });
  if (config === null) return { ok: true, exported: false, reason: '没有活动共享气泡配置' };
  const bytes = fileSystem.readFileSync(shared);
  const archive = shared + '.rollback.' + digest(bytes) + '.bak';
  plainFile(archive, fileSystem);
  if (fileSystem.existsSync(archive) && !fileSystem.readFileSync(archive).equals(bytes)) throw new Error('共享气泡回滚归档冲突');
  const outputs = ['api', 'subscription'].map(mode => {
    const file = path.join(root, mode === 'api' ? '.dshw-bubble.json' : '.dshw-bubble-subscription.json');
    plainFile(file, fileSystem);
    return { file, contents: JSON.stringify(bubbleView(config, mode), null, 2), previous: fileSystem.existsSync(file) ? fileSystem.readFileSync(file) : null };
  });
  if (check) return { ok: true, exported: false, check: true, modes: outputs.length };
  // Preserve both original legacy files before changing either one. The active
  // v2 document remains authoritative until both compatible exports succeed.
  for (const output of outputs) {
    if (output.previous === null) continue;
    const backup = output.file + '.before-compat.' + digest(output.previous) + '.bak';
    plainFile(backup, fileSystem);
    if (fileSystem.existsSync(backup)) {
      if (!fileSystem.readFileSync(backup).equals(output.previous)) throw new Error('旧气泡回滚备份冲突');
    } else atomicResourceWrite(backup, output.previous, { fs: fileSystem, exclusive: true });
  }
  const changed = [];
  try {
    for (const output of outputs) { atomicResourceWrite(output.file, output.contents, { fs: fileSystem }); changed.push(output); }
    if (!fileSystem.readFileSync(shared).equals(bytes)) throw new Error('共享气泡仍在修改，请停止挂件后重试回滚');
    // Archive v2 so a later upgrade migrates the edits made in the old program.
    if (fileSystem.existsSync(archive)) fileSystem.unlinkSync(shared);
    else fileSystem.renameSync(shared, archive);
  } catch (error) {
    for (const output of changed.reverse()) {
      try {
        if (output.previous === null) fileSystem.unlinkSync(output.file);
        else atomicResourceWrite(output.file, output.previous, { fs: fileSystem });
      } catch (restoreError) { throw new Error('气泡导出与恢复失败；共享配置和旧配置备份已保留，请先恢复后再回滚程序', { cause: restoreError }); }
    }
    throw error;
  }
  return { ok: true, exported: true, modes: outputs.length, archived: path.basename(archive) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const index = process.argv.indexOf('--data-dir');
    if (index >= 0 && !process.argv[index + 1]) throw new Error('--data-dir 需要一个目录');
    const dataDir = index >= 0 ? process.argv[index + 1] : DATA_HOME, check = process.argv.includes('--check');
    if (!check && await socketResponds(pipeName(dataDir))) throw new Error('请先停止挂件，再导出共享气泡并回滚程序');
    const result = exportLegacyBubbles(dataDir, { check });
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch (error) { process.stderr.write(error.message + '\n'); process.exitCode = 1; }
}
