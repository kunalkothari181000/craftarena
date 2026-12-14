import { fetchOptigoProducts } from '../services/optigoClient.js';
import { listShopifyProducts, deleteShopifyProduct } from '../services/shopifyClient.js';
import db from '../db/database.js';

async function cleanup() {
  console.log('Fetching live Optigo designs to protect real products...');
  const liveItems = await fetchOptigoProducts();
  const liveDesignSet = new Set(liveItems.map(i => `design:${(i.designno || '').trim()}`));

  console.log(`Live Optigo designs count: ${liveDesignSet.size}`);
  console.log('Fetching existing OptigoSynced products from Shopify...');
  const shopifyProducts = await listShopifyProducts('tag:OptigoSynced');
  console.log(`Found ${shopifyProducts.length} OptigoSynced products in Shopify.`);

  const toDelete = shopifyProducts.filter(p => {
    const tags = p.tags || [];
    return !tags.some(t => liveDesignSet.has(t));
  });

  console.log(`Sandbox / stale products to delete: ${toDelete.length}`);

  let deleted = 0;
  for (const p of toDelete) {
    try {
      await deleteShopifyProduct(p.id);
      deleted++;
      if (deleted % 10 === 0 || deleted === toDelete.length) {
        console.log(`Deleted ${deleted}/${toDelete.length}...`);
      }
    } catch (err) {
      console.error(`Failed to delete ${p.id} (${p.title}):`, err.message);
    }
  }

  // Clear local SQLite cache for stale items so DB stays consistent
  db.exec('DELETE FROM variants; DELETE FROM products;');
  console.log(`Cleanup complete! Deleted ${deleted} sandbox products and cleared local cache.`);
}

cleanup();
