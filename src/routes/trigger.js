import { config } from '../config/env.js';
import { runPriceAndStockSync } from '../jobs/syncPrices.js';
import { runCatalogueSync } from '../jobs/syncCatalogue.js';
import { syncState } from '../jobs/syncState.js';

export async function handleTriggerSync(req, res) {
  const token = req.query.token || req.headers['x-sync-token'] || req.body?.token;
  const mode = req.query.mode || req.body?.mode || 'prices';
  const wait = req.query.wait === 'true';

  if (!token || token !== config.syncTriggerToken) {
    return res.status(403).json({ error: 'Unauthorized: Invalid or missing sync trigger token' });
  }

  if (syncState.running) {
    return res.status(429).json({
      success: false,
      message: `A "${syncState.mode}" sync is already in progress (${syncState.processed}/${syncState.total}).`
    });
  }

  console.log(`[Manual Trigger] Initiated sync in mode: "${mode}" (wait=${wait})...`);

  const runner = mode === 'catalogue' ? runCatalogueSync : runPriceAndStockSync;

  if (wait) {
    const result = await runner();
    return res.status(result.success ? 200 : 500).json({
      success: result.success,
      message: result.success ? `Sync in mode "${mode}" completed.` : result.error,
      result
    });
  }

  // Run in background so reverse proxies (Hostinger 30s-60s HTTP timeout) never kill the request
  runner().catch(err => console.error(`[Background Sync Error]:`, err));

  return res.status(202).json({
    success: true,
    started: true,
    mode,
    message: `${mode === 'catalogue' ? 'Full Catalogue' : 'Gold Rate & Price'} sync started in background.`
  });
}
