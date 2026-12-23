import { fetchOptigoProducts } from '../services/optigoClient.js';
import { groupProductsByDesign } from '../services/productGrouper.js';
import {
  listShopifyProducts,
  buildVariantJewelleryMetafields,
  batchSetMetafields
} from '../services/shopifyClient.js';

async function run() {
  console.log('[Price Breakup Backfill] Fetching Optigo catalogue...');
  const rawItems = await fetchOptigoProducts();
  const grouped = groupProductsByDesign(rawItems);

  const optigoBySku = new Map();
  for (const g of grouped) {
    for (const v of g.variants) {
      optigoBySku.set(v.sku, v);
    }
  }
  console.log(`[Price Breakup Backfill] Loaded ${optigoBySku.size} Optigo variants.`);

  console.log('[Price Breakup Backfill] Fetching existing Shopify products...');
  const shopifyProducts = await listShopifyProducts('tag:OptigoSynced');
  console.log(`[Price Breakup Backfill] Found ${shopifyProducts.length} Shopify products.`);

  const allMetafields = [];
  let matchedVariants = 0;

  for (const p of shopifyProducts) {
    for (const sv of (p.variants?.nodes || [])) {
      const optigoVar = sv.sku ? optigoBySku.get(sv.sku) : null;
      if (!optigoVar) continue;
      matchedVariants++;
      allMetafields.push(...buildVariantJewelleryMetafields(sv.id, optigoVar));
    }
  }

  console.log(`[Price Breakup Backfill] Syncing ${allMetafields.length} metafields across ${matchedVariants} live variants...`);
  const res = await batchSetMetafields(allMetafields);
  console.log(`[Price Breakup Backfill] DONE! Updated ${res.updated} metafields across ${matchedVariants} variants.`);
}

run().catch(err => {
  console.error('[Price Breakup Backfill Error]:', err);
  process.exit(1);
});
