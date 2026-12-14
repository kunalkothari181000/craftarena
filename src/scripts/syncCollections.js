import { fetchOptigoProducts } from '../services/optigoClient.js';
import { groupProductsByDesign } from '../services/productGrouper.js';
import { refreshShopifyAccessToken } from '../services/shopifyClient.js';
import { syncAutomatedCollections } from '../services/collectionSync.js';

async function main() {
  await refreshShopifyAccessToken();
  console.log('Fetching live Optigo products to build Smart Collections...');
  const rawItems = await fetchOptigoProducts();
  const grouped = groupProductsByDesign(rawItems);

  const result = await syncAutomatedCollections(grouped);
  console.log('Collections Sync Result:', result);
}

main();
