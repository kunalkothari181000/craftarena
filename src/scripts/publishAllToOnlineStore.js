import { refreshShopifyAccessToken, listShopifyProducts, publishProductToOnlineStore, getOnlineStorePublicationId } from '../services/shopifyClient.js';

async function publishAll() {
  await refreshShopifyAccessToken();
  console.log('Checking Online Store publication access...');
  const pubId = await getOnlineStorePublicationId();
  console.log(`Found Online Store Publication: ${pubId}`);

  const products = await listShopifyProducts('tag:OptigoSynced');
  console.log(`Found ${products.length} OptigoSynced products in Shopify. Publishing all to Online Store...`);

  let published = 0;
  for (const p of products) {
    const ok = await publishProductToOnlineStore(p.id);
    if (ok) published++;
    if (published % 15 === 0 && published > 0) {
      console.log(`Published ${published}/${products.length}...`);
    }
  }

  console.log(`Done! Published ${published}/${products.length} products to Online Store.`);
}

publishAll();
