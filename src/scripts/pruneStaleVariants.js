import { fetchOptigoProducts } from '../services/optigoClient.js';
import { groupProductsByDesign } from '../services/productGrouper.js';
import {
  listShopifyProducts,
  syncExistingProductVariants,
  updateShopifyProduct
} from '../services/shopifyClient.js';

async function run() {
  console.log('[Stale Variant Cleanup] Fetching live Optigo catalogue...');
  const rawItems = await fetchOptigoProducts();
  const grouped = groupProductsByDesign(rawItems);
  const groupedByDesign = new Map(grouped.map(g => [g.designno, g]));

  console.log(`[Stale Variant Cleanup] Loaded ${grouped.length} designs (${rawItems.length} active Optigo rows).`);
  const shopifyProducts = await listShopifyProducts('tag:OptigoSynced');
  console.log(`[Stale Variant Cleanup] Checking ${shopifyProducts.length} Shopify products...`);

  let syncedProducts = 0;
  let totalRemoved = 0;
  let totalAdded = 0;

  for (let i = 0; i < shopifyProducts.length; i++) {
    const sp = shopifyProducts[i];
    const designTag = (sp.tags || []).find(t => t.startsWith('design:'));
    const designNo = designTag ? designTag.slice('design:'.length).trim() : null;
    const design = designNo ? groupedByDesign.get(designNo) : null;
    if (!design) continue;

    const liveSkus = (sp.variants?.nodes || []).map(v => v.sku).filter(Boolean);
    const targetSkus = new Set(design.variants.map(v => v.sku));
    const hasStale = liveSkus.some(sku => !targetSkus.has(sku));
    const hasMissing = design.variants.some(v => !liveSkus.includes(v.sku));

    if (!hasStale && !hasMissing) continue;

    try {
      const res = await syncExistingProductVariants(sp.id, design);
      await updateShopifyProduct(sp.id, design, design.images);
      syncedProducts++;
      totalRemoved += res.removedCount || 0;
      totalAdded += res.createdCount || 0;
      console.log(
        `  [${syncedProducts}] ${design.designno}: removed=${res.removedCount || 0}, added=${res.createdCount || 0}, final=${res.variantNodes?.length || 0}`
      );
    } catch (err) {
      console.error(`  [ERROR] ${design.designno}:`, err.message);
    }
  }

  console.log(`\n[Stale Variant Cleanup] DONE! Updated ${syncedProducts} products | Pruned ${totalRemoved} stale variants | Added ${totalAdded} missing variants.`);
}

run().catch(err => {
  console.error('[Stale Variant Cleanup Error]:', err);
  process.exit(1);
});
