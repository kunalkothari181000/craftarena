import { listShopifyProducts, reorderProductMediaAndAssignVariants } from '../services/shopifyClient.js';

async function run() {
  console.log('[Image Sequence Sync] Fetching all OptigoSynced Shopify products...');
  const products = await listShopifyProducts('tag:OptigoSynced');
  console.log(`[Image Sequence Sync] Found ${products.length} products. Checking media order (1, 2, 3...) & variant images...`);

  let reorderedCount = 0;
  let linkedVariantsTotal = 0;

  for (let i = 0; i < products.length; i++) {
    const p = products[i];
    try {
      const res = await reorderProductMediaAndAssignVariants(p.id);
      if (res.reordered) reorderedCount++;
      linkedVariantsTotal += res.variantsLinked;
      if (res.reordered || res.variantsLinked > 0) {
        console.log(`  [${i + 1}/${products.length}] ${p.title}: reordered=${res.reordered}, variantsLinked=${res.variantsLinked}`);
      }
    } catch (err) {
      console.error(`  [${i + 1}/${products.length}] Failed on ${p.title}:`, err.message);
    }
  }

  console.log(`\n[Image Sequence Sync] DONE! Reordered ${reorderedCount}/${products.length} products into 1 -> 2 -> 3 order. Variant images linked: ${linkedVariantsTotal}.`);
}

run().catch(err => {
  console.error('[Image Sequence Sync Error]:', err);
  process.exit(1);
});
