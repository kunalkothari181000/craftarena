export const syncState = {
  running: false,
  mode: null,
  processed: 0,
  total: 0,
  currentDesign: null,
  startedAt: null,
  finishedAt: null,
  lastResult: null
};

export function startSyncState(mode, total = 0) {
  syncState.running = true;
  syncState.mode = mode;
  syncState.processed = 0;
  syncState.total = total;
  syncState.currentDesign = null;
  syncState.startedAt = new Date().toISOString();
  syncState.finishedAt = null;
  syncState.lastResult = null;
}

export function updateSyncProgress(processed, total, currentDesign = null) {
  syncState.processed = processed;
  if (typeof total === 'number') syncState.total = total;
  syncState.currentDesign = currentDesign;
}

export function finishSyncState(result) {
  syncState.running = false;
  syncState.currentDesign = null;
  syncState.finishedAt = new Date().toISOString();
  syncState.lastResult = result;
}
