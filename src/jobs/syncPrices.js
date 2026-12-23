import { fetchOptigoProducts } from '../services/optigoClient.js';
import { groupProductsByDesign } from '../services/productGrouper.js';
import { findPriceAndStockDiffs } from '../services/priceDiffEngine.js';
import {
  bulkUpdateVariantPrices,
  bulkUpdateInventoryQuantities,
  buildVariantJewelleryMetafields,
  batchSetMetafields
} from '../services/shopifyClient.js';
import { startSyncState, updateSyncProgress, finishSyncState } from './syncState.js';
import { runCatalogueSync } from './syncCatalogue.js';
import { config } from '../config/env.js';
import db from '../db/database.js';

export async function runPriceAndStockSync() {
  const startTime = Date.now();
  startSyncState('prices', 0);
  console.log(`\n==================================================`);
  console.log(`[Gold Rate & Price Sync] Starting at ${new Date().toISOString()}...`);

  try {
    const rawItems = await fetchOptigoProducts();
    const grouped = groupProductsByDesign(rawItems);

    const diff = findPriceAndStockDiffs(grouped);
    updateSyncProgress(0, diff.priceUpdates.length + diff.stockUpdates.length);
    console.log(`[Price Sync] Analyzed ${diff.totalDesigns} designs across ${rawItems.length} items.`);
    console.log(`[Price Sync] Found ${diff.priceUpdates.length} price changes, ${diff.stockUpdates.length} stock changes, ${diff.newDesigns.length} new designs, ${diff.variantSyncDesigns.length} variant updates, ${diff.productInfoUpdates.length} info updates.`);

    // If new products, new variants, or product info edits were detected during the 3-hour check, automatically run full catalogue sync
    if (diff.newDesigns.length > 0 || diff.variantSyncDesigns.length > 0 || diff.productInfoUpdates.length > 0) {
      console.log(`[Price Sync] New designs, variants, or product edits detected — delegating to Full Catalogue Sync automatically...`);
      return await runCatalogueSync();
    }

    let updatedPriceCount = 0;
    let updatedStockCount = 0;

    const hasClientCreds = !!(config.shopify.clientId && config.shopify.clientSecret);
    const isPlaceholder = !config.shopify.shopDomain ||
      config.shopify.shopDomain.includes('your-store-name') ||
      (!hasClientCreds && (!config.shopify.accessToken || config.shopify.accessToken.includes('shpat_xxxx')));

    // Apply price updates to Shopify
    if (diff.priceUpdates.length > 0) {
      if (isPlaceholder) {
        console.log(`[Price Sync Dry-Run] Detected ${diff.priceUpdates.length} variants needing price updates.`);
        updatedPriceCount = diff.priceUpdates.length;
      } else {
        console.log(`[Price Sync] Dispatching ${diff.priceUpdates.length} variant price updates to Shopify GraphQL...`);
        const result = await bulkUpdateVariantPrices(diff.priceUpdates);
        updatedPriceCount = result.updatedCount;

        // Keep live Price Breakup metafields in sync whenever gold/diamond prices change
        const variantMap = new Map();
        for (const g of grouped) {
          for (const v of g.variants) variantMap.set(v.articleno, v);
        }
        const breakupMetafields = [];
        for (const p of diff.priceUpdates) {
          const v = variantMap.get(p.articleno);
          if (v && p.shopifyVariantId) {
            breakupMetafields.push(...buildVariantJewelleryMetafields(p.shopifyVariantId, v));
          }
        }
        if (breakupMetafields.length > 0) {
          await batchSetMetafields(breakupMetafields);
        }
      }

      const updateDb = db.prepare(`
        UPDATE variants
        SET price = ?, saleprice = ?, goldamount = ?, makingcharge = ?, taxamount = ?, last_synced_at = ?
        WHERE articleno = ?
      `);

      for (const p of diff.priceUpdates) {
        updateDb.run(p.newPrice, p.newPrice, p.goldamount, p.makingcharge, p.taxamount, new Date().toISOString(), p.articleno);
      }
    }

    // Apply stock updates to Shopify
    if (diff.stockUpdates.length > 0) {
      if (isPlaceholder) {
        updatedStockCount = diff.stockUpdates.length;
      } else {
        console.log(`[Stock Sync] Dispatching ${diff.stockUpdates.length} variant inventory updates to Shopify GraphQL...`);
        const result = await bulkUpdateInventoryQuantities(diff.stockUpdates);
        updatedStockCount = result.updatedCount;
      }

      const updateStockDb = db.prepare(`
        UPDATE variants SET stockquantity = ?, last_synced_at = ? WHERE articleno = ?
      `);

      for (const s of diff.stockUpdates) {
        updateStockDb.run(s.newStock, new Date().toISOString(), s.articleno);
      }
    }

    const totalUpdated = updatedPriceCount + updatedStockCount;
    const duration = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`[Price Sync] Complete in ${duration}s. Updated ${updatedPriceCount} prices, ${updatedStockCount} stocks.`);

    db.prepare(`
      INSERT INTO sync_logs (sync_type, status, total_items, updated_items, details)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      'PRICES',
      'SUCCESS',
      rawItems.length,
      totalUpdated,
      `Duration: ${duration}s. Updated: ${updatedPriceCount} prices, ${updatedStockCount} stocks.`
    );

    const finalRes = {
      success: true,
      duration,
      priceUpdates: diff.priceUpdates.length,
      stockUpdates: diff.stockUpdates.length,
      updatedCount: totalUpdated
    };
    finishSyncState(finalRes);
    return finalRes;
  } catch (err) {
    console.error(`[Price Sync Error]:`, err);
    db.prepare(`
      INSERT INTO sync_logs (sync_type, status, total_items, updated_items, details)
      VALUES (?, ?, ?, ?, ?)
    `).run('PRICES', 'FAILED', 0, 0, err.message);

    const errRes = { success: false, error: err.message };
    finishSyncState(errRes);
    return errRes;
  }
}
