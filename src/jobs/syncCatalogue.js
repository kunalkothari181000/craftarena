import { fetchOptigoProducts } from '../services/optigoClient.js';
import { groupProductsByDesign } from '../services/productGrouper.js';
import {
  findPriceAndStockDiffs,
  persistProductSync,
  persistVariantSync
} from '../services/priceDiffEngine.js';
import {
  createShopifyProduct,
  findShopifyProductByDesign,
  bulkUpdateVariantPrices,
  bulkUpdateInventoryQuantities,
  setJewelleryMetafields
} from '../services/shopifyClient.js';
import { config } from '../config/env.js';
import db from '../db/database.js';

export async function runCatalogueSync() {
  const startTime = Date.now();
  console.log(`\n==================================================`);
  console.log(`[Full Catalogue Sync] Starting at ${new Date().toISOString()}...`);

  try {
    const rawItems = await fetchOptigoProducts();
    const grouped = groupProductsByDesign(rawItems);
    const diff = findPriceAndStockDiffs(grouped);

    console.log(`[Catalogue Sync] Total designs: ${grouped.length}. Designs missing from local DB: ${diff.newDesigns.length}`);

    let createdProducts = 0;
    let relinkedProducts = 0;

    // Check if real Shopify credentials exist before attempting GraphQL calls
    const hasClientCreds = !!(config.shopify.clientId && config.shopify.clientSecret);
    const isPlaceholder = !config.shopify.shopDomain ||
      config.shopify.shopDomain.includes('your-store-name') ||
      (!hasClientCreds && (!config.shopify.accessToken || config.shopify.accessToken.includes('shpat_xxxx')));

    if (isPlaceholder) {
      console.warn(`[Catalogue Sync] Shopify credentials are placeholders in .env.`);
      for (const group of grouped) {
        persistProductSync(group, `gid://shopify/Product/dryrun_${group.designno}`);
        for (const v of group.variants) {
          persistVariantSync(v, `gid://shopify/ProductVariant/dryrun_${v.articleno}`, `gid://shopify/InventoryItem/dryrun_${v.articleno}`);
        }
      }

      const duration = ((Date.now() - startTime) / 1000).toFixed(2);
      return { success: true, mode: 'DRY_RUN_CACHED', designsCached: grouped.length, duration };
    }

    // Process designs not yet in local DB (check Shopify first to prevent duplicates!)
    for (const design of diff.newDesigns) {
      try {
        const existingInShopify = await findShopifyProductByDesign(design.designno, design.variants[0]?.sku);

        if (existingInShopify) {
          console.log(`[Relinked Existing] Design: ${design.designno} -> ${existingInShopify.id}`);
          persistProductSync(design, existingInShopify.id);

          const shopifyVariants = existingInShopify.variants?.nodes || [];
          const priceUpdates = [];
          const stockUpdates = [];

          for (let i = 0; i < design.variants.length; i++) {
            const v = design.variants[i];
            const matchedNode = shopifyVariants.find(sv => sv.sku === v.sku) || shopifyVariants[i];
            const shopifyVariantId = matchedNode ? matchedNode.id : null;
            const inventoryItemId = matchedNode?.inventoryItem?.id || null;

            persistVariantSync(v, shopifyVariantId, inventoryItemId);

            if (shopifyVariantId) {
              priceUpdates.push({
                shopifyProductId: existingInShopify.id,
                shopifyVariantId,
                newPrice: v.price,
                compareAtPrice: v.compareAtPrice
              });
            }
            if (inventoryItemId) {
              stockUpdates.push({
                shopifyInventoryItemId: inventoryItemId,
                newStock: v.stock
              });
            }
          }

          if (priceUpdates.length > 0) await bulkUpdateVariantPrices(priceUpdates);
          if (stockUpdates.length > 0) await bulkUpdateInventoryQuantities(stockUpdates);
          relinkedProducts++;
          continue;
        }

        console.log(`[Creating Product] Design: ${design.designno} - "${design.title}"...`);
        const created = await createShopifyProduct(design);
        const shopifyProductId = created.id;

        persistProductSync(design, shopifyProductId);

        const shopifyVariants = created.variants?.nodes || [];
        for (let i = 0; i < design.variants.length; i++) {
          const v = design.variants[i];
          const matchedNode = shopifyVariants.find(sv => sv.sku === v.sku) || shopifyVariants[i];
          const shopifyVariantId = matchedNode ? matchedNode.id : null;
          const inventoryItemId = matchedNode?.inventoryItem?.id || null;

          persistVariantSync(v, shopifyVariantId, inventoryItemId);

          if (shopifyVariantId) {
            await setJewelleryMetafields(shopifyVariantId, [
              { key: 'gross_weight', value: `${v.grosswt} g`, namespace: 'jewellery' },
              { key: 'net_gold_weight', value: `${v.metalwt} g`, namespace: 'jewellery' },
              { key: 'gold_price', value: `₹${v.goldamount}`, namespace: 'jewellery' },
              { key: 'making_charge', value: `₹${v.makingcharge}`, namespace: 'jewellery' },
              { key: 'hsn_code', value: '71131910', namespace: 'compliance' }
            ]);
          }
        }

        await setJewelleryMetafields(shopifyProductId, [
          { key: 'design_code', value: design.designno, namespace: 'jewellery' },
          { key: 'hsn_code', value: '71131910', namespace: 'compliance' },
          { key: 'raw_diamond_specs', value: design.variants[0]?.diamond || '', namespace: 'jewellery' }
        ]);

        createdProducts++;
      } catch (err) {
        console.error(`[Product Sync Failed on ${design.designno}]:`, err.message);
      }
    }

    // Also apply any price or stock diffs on already-linked designs
    let priceUpdatedCount = 0;
    let stockUpdatedCount = 0;
    if (diff.priceUpdates.length > 0) {
      const res = await bulkUpdateVariantPrices(diff.priceUpdates);
      priceUpdatedCount = res.updatedCount;
    }
    if (diff.stockUpdates.length > 0) {
      const res = await bulkUpdateInventoryQuantities(diff.stockUpdates);
      stockUpdatedCount = res.updatedCount;
    }

    const duration = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`[Catalogue Sync Complete] Created: ${createdProducts}, Relinked: ${relinkedProducts}, Prices Updated: ${priceUpdatedCount}, Stock Updated: ${stockUpdatedCount} in ${duration}s.`);

    db.prepare(`
      INSERT INTO sync_logs (sync_type, status, total_items, updated_items, details)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      'CATALOGUE',
      'SUCCESS',
      grouped.length,
      createdProducts + relinkedProducts + priceUpdatedCount,
      `Created ${createdProducts}, relinked ${relinkedProducts}, price updates ${priceUpdatedCount}, stock updates ${stockUpdatedCount} (${duration}s)`
    );

    return { success: true, createdProducts, relinkedProducts, priceUpdatedCount, stockUpdatedCount, duration };
  } catch (err) {
    console.error(`[Catalogue Sync Error]:`, err);
    db.prepare(`
      INSERT INTO sync_logs (sync_type, status, total_items, updated_items, details)
      VALUES (?, ?, ?, ?, ?)
    `).run('CATALOGUE', 'FAILED', 0, 0, err.message);

    return { success: false, error: err.message };
  }
}
