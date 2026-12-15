import { parentPort, workerData } from 'node:worker_threads';
import { SessionReader } from './session-monitor.mjs';

let enabled = workerData.enabled !== false, initial = true, events = [], rootEnds = new Map();
let childEnds = new Map(), immediatePending = false;
let recoveryReported = false;
const reader = new SessionReader({ ...workerData,
  onStart: meta => events.push({ type: 'start', meta }),
  onEnd: meta => events.push({ type: 'end', meta }),
  onUpdate: meta => events.push({ type: 'update', meta }),
});
function tick() {
  events = [];
  if (enabled) { reader.tick(initial, { forceDiscover: rootEnds.size > 0 || childEnds.size > 0 }); initial = false; }
  // Child records precede root endings discovered in the same scan, so the
  // final estimate can include each child's independently recorded usage.
  for (const item of events.filter(x => x.type === 'end')) {
    if (!item.meta.isSubagent) rootEnds.set(item.meta.id, { item, discoverAfter: reader.discoveryGeneration + 1 });
    else if (item.meta.lineageComplete === false) childEnds.set(item.meta.id, { item, discoverAfter: reader.discoveryGeneration + 1 });
  }
  const endingIds = new Set(events.filter(x => x.type === 'end').map(x => x.meta.id));
  const latestUpdates = new Map(events.filter(x => x.type === 'update').map(x => [x.meta.id, x]));
  const rest = events.filter(x => (x.type !== 'end' || x.meta.isSubagent && !childEnds.has(x.meta.id)) &&
    (x.type !== 'update' || (!endingIds.has(x.meta.id) && latestUpdates.get(x.meta.id) === x)));
  const status = reader.status();
  const recoveryComplete = enabled && !initial && !status.error && !status.catchingUp && !recoveryReported;
  if (recoveryComplete) recoveryReported = true;
  const releasedChildren = [], releasedRoots = [];
  if (!status.catchingUp) {
    for (const [id, waiting] of childEnds) if (reader.discoveryGeneration >= waiting.discoverAfter) {
      releasedChildren.push({ ...waiting.item, meta: reader.annotateLineage(waiting.item.meta) }); childEnds.delete(id);
    }
    for (const [id, waiting] of rootEnds) if (reader.discoveryGeneration >= waiting.discoverAfter) {
      releasedRoots.push({ ...waiting.item, meta: { ...waiting.item.meta, scanComplete: reader.scanCompleteFor(waiting.item.meta) } }); rootEnds.delete(id);
    }
  }
  parentPort.postMessage({ status, recoveryComplete, events: [...rest, ...releasedChildren, ...releasedRoots] });
  if (enabled && (status.catchingUp || rootEnds.size || childEnds.size) && !immediatePending) {
    immediatePending = true; setImmediate(() => { immediatePending = false; tick(); });
  }
}
parentPort.on('message', state => { enabled = state.enabled !== false; reader.defaultModel = state.defaultModel || ''; });
tick();
setInterval(tick, workerData.intervalMs).unref();
