import { fetchOptigoProducts } from '../services/optigoClient.js';
import { groupProductsByDesign } from '../services/productGrouper.js';
import {
  findPriceAndStockDiffs,
  persistProductSync,
  persistVariantSync
} from '../services/priceDiffEngine.js';
import {
  createShopifyProduct,
  updateShopifyProduct,
  syncExistingProductVariants,
  findShopifyProductByDesign,
  listShopifyProducts,
  bulkUpdateVariantPrices,
  bulkUpdateInventoryQuantities,
  setJewelleryMetafields
} from '../services/shopifyClient.js';
import { parseImageUrls } from '../services/normalizer.js';
import { syncAutomatedCollections } from '../services/collectionSync.js';
import { startSyncState, updateSyncProgress, finishSyncState } from './syncState.js';
import { config } from '../config/env.js';
import db from '../db/database.js';

export async function runCatalogueSync() {
  const startTime = Date.now();
  startSyncState('catalogue', 0);
  console.log(`\n==================================================`);
  console.log(`[Full Catalogue Sync] Starting at ${new Date().toISOString()}...`);

  try {
    const rawItems = await fetchOptigoProducts();
    const grouped = groupProductsByDesign(rawItems);
    const diff = findPriceAndStockDiffs(grouped);

    updateSyncProgress(0, diff.newDesigns.length);
    console.log(`[Catalogue Sync] Total designs: ${grouped.length}. Designs missing from local DB: ${diff.newDesigns.length}`);

    let createdProducts = 0;
    let relinkedProducts = 0;
    const relinkPriceUpdates = [];
    const relinkStockUpdates = [];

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
      const res = { success: true, mode: 'DRY_RUN_CACHED', designsCached: grouped.length, duration };
      finishSyncState(res);
      return res;
    }

    // Build fast batch index of existing Shopify products if any designs are missing from local DB
    const shopifyByDesignTag = new Map();
    const shopifyBySku = new Map();
    if (diff.newDesigns.length > 0) {
      console.log(`[Catalogue Sync] Indexing existing OptigoSynced products from Shopify...`);
      const existingList = await listShopifyProducts('tag:OptigoSynced');
      for (const p of existingList) {
        for (const tag of (p.tags || [])) {
          if (tag.startsWith('design:')) {
            shopifyByDesignTag.set(tag, p);
          }
        }
        for (const v of (p.variants?.nodes || [])) {
          if (v.sku) shopifyBySku.set(v.sku, p);
        }
      }
      console.log(`[Catalogue Sync] Indexed ${existingList.length} existing Shopify products.`);
    }

    let processed = 0;
    for (const design of diff.newDesigns) {
      processed++;
      updateSyncProgress(processed, diff.newDesigns.length, design.designno);

      try {
        let existingInShopify = shopifyByDesignTag.get(`design:${design.designno}`);
        if (!existingInShopify && design.variants[0]?.sku) {
          existingInShopify = shopifyBySku.get(design.variants[0].sku);
        }
        if (!existingInShopify) {
          existingInShopify = await findShopifyProductByDesign(design.designno, design.variants[0]?.sku);
        }

        if (existingInShopify) {
          console.log(`[Relinked Existing] Design: ${design.designno} -> ${existingInShopify.id}`);
          persistProductSync(design, existingInShopify.id);

          const shopifyVariants = existingInShopify.variants?.nodes || [];
          let missingInShopify = false;

          for (let i = 0; i < design.variants.length; i++) {
            const v = design.variants[i];
            const matchedNode = shopifyVariants.find(sv => sv.sku === v.sku)
              || (shopifyVariants.length === 1 && i === 0 ? shopifyVariants[0] : null);
            const shopifyVariantId = matchedNode ? matchedNode.id : null;
            const inventoryItemId = matchedNode?.inventoryItem?.id || null;

            if (!shopifyVariantId) {
              missingInShopify = true;
            } else {
              persistVariantSync(v, shopifyVariantId, inventoryItemId);
              if (Math.abs(parseFloat(matchedNode.price || '0') - v.price) > 0.01) {
                relinkPriceUpdates.push({
                  shopifyProductId: existingInShopify.id,
                  shopifyVariantId,
                  newPrice: v.price,
                  compareAtPrice: v.compareAtPrice
                });
              }
            }
          }

          if (missingInShopify && !diff.variantSyncDesigns.some(x => x.design.designno === design.designno)) {
            diff.variantSyncDesigns.push({ design, shopifyProductId: existingInShopify.id });
          }

          relinkedProducts++;
          continue;
        }

        console.log(`[Creating Product] (${processed}/${diff.newDesigns.length}) Design: ${design.designno} - "${design.title}"...`);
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

    // Sync new variants added under already-existing designs
    let newVariantsCount = 0;
    const updatedInVariantLoop = new Set();
    let vIdx = 0;
    const totalTasks = diff.newDesigns.length + diff.variantSyncDesigns.length;
    for (const item of diff.variantSyncDesigns) {
      vIdx++;
      updateSyncProgress(diff.newDesigns.length + vIdx, totalTasks, item.design.designno);
      try {
        console.log(`[Syncing New Variants] (${vIdx}/${diff.variantSyncDesigns.length}) Design: ${item.design.designno} (${item.design.variants.length} total variants in Optigo)...`);
        const vRes = await syncExistingProductVariants(item.shopifyProductId, item.design);
        newVariantsCount += vRes.createdCount;

        const allNodes = vRes.variantNodes || [];
        for (const v of item.design.variants) {
          const node = allNodes.find(n => n.sku === v.sku);
          if (node) {
            persistVariantSync(v, node.id, node.inventoryItem?.id || null);
            if (Math.abs(parseFloat(node.price || '0') - v.price) > 0.01) {
              relinkPriceUpdates.push({
                shopifyProductId: item.shopifyProductId,
                shopifyVariantId: node.id,
                newPrice: v.price,
                compareAtPrice: v.compareAtPrice
              });
            }
            const isNewlyCreated = (vRes.createdNodes || []).some(cn => cn.id === node.id);
            if (isNewlyCreated) {
              await setJewelleryMetafields(node.id, [
                { key: 'gross_weight', value: `${v.grosswt} g`, namespace: 'jewellery' },
                { key: 'net_gold_weight', value: `${v.metalwt} g`, namespace: 'jewellery' },
                { key: 'gold_price', value: `₹${v.goldamount}`, namespace: 'jewellery' },
                { key: 'making_charge', value: `₹${v.makingcharge}`, namespace: 'jewellery' },
                { key: 'hsn_code', value: '71131910', namespace: 'compliance' }
              ]);
            }
          }
        }

        // Refresh product description table (Available Purity / Colors)
        await updateShopifyProduct(item.shopifyProductId, item.design, item.design.images);
        persistProductSync(item.design, item.shopifyProductId);
        updatedInVariantLoop.add(item.design.designno);
      } catch (err) {
        console.error(`[Variant Sync Failed on ${item.design.designno}]:`, err.message);
      }
    }

    // Update existing products whose title, description, tags, status, specs, or images changed in Optigo
    let updatedInfoCount = 0;
    for (const item of diff.productInfoUpdates) {
      if (updatedInVariantLoop.has(item.design.designno)) continue;
      try {
        const oldImages = parseImageUrls(item.oldRaw?.imagesrc || '');
        await updateShopifyProduct(item.shopifyProductId, item.design, oldImages);
        await setJewelleryMetafields(item.shopifyProductId, [
          { key: 'design_code', value: item.design.designno, namespace: 'jewellery' },
          { key: 'hsn_code', value: '71131910', namespace: 'compliance' },
          { key: 'raw_diamond_specs', value: item.design.variants[0]?.diamond || '', namespace: 'jewellery' }
        ]);
        persistProductSync(item.design, item.shopifyProductId);
        updatedInfoCount++;
        console.log(`[Product Info Updated] Design: ${item.design.designno}`);
      } catch (err) {
        console.error(`[Product Info Update Failed on ${item.design.designno}]:`, err.message);
      }
    }

    // Apply any price or stock diffs (both newly relinked diffs & existing DB diffs)
    const allPriceUpdates = [...relinkPriceUpdates, ...diff.priceUpdates];
    const allStockUpdates = [...relinkStockUpdates, ...diff.stockUpdates];

    let priceUpdatedCount = 0;
    let stockUpdatedCount = 0;
    if (allPriceUpdates.length > 0) {
      const res = await bulkUpdateVariantPrices(allPriceUpdates);
      priceUpdatedCount = res.updatedCount;
      const updateDb = db.prepare(`
        UPDATE variants SET price = ?, saleprice = ?, goldamount = ?, makingcharge = ?, taxamount = ?, last_synced_at = ?
        WHERE articleno = ?
      `);
      for (const p of diff.priceUpdates) {
        updateDb.run(p.newPrice, p.newPrice, p.goldamount, p.makingcharge, p.taxamount, new Date().toISOString(), p.articleno);
      }
    }
    if (allStockUpdates.length > 0) {
      const res = await bulkUpdateInventoryQuantities(allStockUpdates);
      stockUpdatedCount = res.updatedCount;
      const updateStockDb = db.prepare(`UPDATE variants SET stockquantity = ?, last_synced_at = ? WHERE articleno = ?`);
      for (const s of diff.stockUpdates) {
        updateStockDb.run(s.newStock, new Date().toISOString(), s.articleno);
      }
    }

    // Automatically ensure Smart Collections exist for all categories, collections & subcategories
    const collectionStats = await syncAutomatedCollections(grouped);

    const duration = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`[Catalogue Sync Complete] Created: ${createdProducts}, New Variants: ${newVariantsCount}, Updated Info: ${updatedInfoCount}, Relinked: ${relinkedProducts}, Collections Created: ${collectionStats.createdCount}, Prices Updated: ${priceUpdatedCount}, Stock Updated: ${stockUpdatedCount} in ${duration}s.`);

    db.prepare(`
      INSERT INTO sync_logs (sync_type, status, total_items, updated_items, details)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      'CATALOGUE',
      'SUCCESS',
      grouped.length,
      createdProducts + newVariantsCount + updatedInfoCount + relinkedProducts + priceUpdatedCount,
      `Created ${createdProducts}, +${newVariantsCount} variants, info updated ${updatedInfoCount}, relinked ${relinkedProducts}, collections +${collectionStats.createdCount}, price updates ${priceUpdatedCount}, stock updates ${stockUpdatedCount} (${duration}s)`
    );

    const finalRes = { success: true, createdProducts, newVariantsCount, updatedInfoCount, relinkedProducts, collectionsCreated: collectionStats.createdCount, priceUpdatedCount, stockUpdatedCount, duration };
    finishSyncState(finalRes);
    return finalRes;
  } catch (err) {
    console.error(`[Catalogue Sync Error]:`, err);
    db.prepare(`
      INSERT INTO sync_logs (sync_type, status, total_items, updated_items, details)
      VALUES (?, ?, ?, ?, ?)
    `).run('CATALOGUE', 'FAILED', 0, 0, err.message);

    const errRes = { success: false, error: err.message };
    finishSyncState(errRes);
    return errRes;
  }
}
