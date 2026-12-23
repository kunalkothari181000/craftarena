import { config } from '../config/env.js';
import { parseImageMeta, findBestImageForVariant } from './normalizer.js';

let primaryLocationId = null;
let onlineStorePublicationId = null;
let currentAccessToken = config.shopify.accessToken;

/**
 * Automatically fetch or refresh Shopify access token using Client Credentials
 */
export async function refreshShopifyAccessToken() {
  const { shopDomain, clientId, clientSecret } = config.shopify;

  if (!clientId || !clientSecret) {
    return currentAccessToken;
  }

  const endpoint = `https://${shopDomain}/admin/oauth/access_token`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'client_credentials'
    })
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Failed to refresh Shopify token: HTTP ${res.status} - ${errorText}`);
  }

  const data = await res.json();
  if (data.access_token) {
    currentAccessToken = data.access_token;
    config.shopify.accessToken = data.access_token;
    return currentAccessToken;
  }

  throw new Error(`Failed to obtain access token from response: ${JSON.stringify(data)}`);
}

/**
 * Execute GraphQL query against Shopify Admin API with rate-limit and auto-refresh handling
 */
export async function shopifyGraphQL(query, variables = {}, retries = 3) {
  const { shopDomain, apiVersion } = config.shopify;

  if (!currentAccessToken && config.shopify.clientId && config.shopify.clientSecret) {
    await refreshShopifyAccessToken();
  }

  if (!shopDomain || !currentAccessToken) {
    throw new Error('Shopify credentials (domain and token or client credentials) are not configured.');
  }

  const endpoint = `https://${shopDomain}/admin/api/${apiVersion}/graphql.json`;

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': currentAccessToken
        },
        body: JSON.stringify({ query, variables })
      });

      // Handle token expiration
      if (response.status === 401 && config.shopify.clientId && config.shopify.clientSecret) {
        console.log('[Shopify Auth] Token expired or invalid. Refreshing token...');
        await refreshShopifyAccessToken();
        continue;
      }

      if (response.status === 429) {
        const retryAfter = parseFloat(response.headers.get('Retry-After') || '2');
        console.warn(`[Shopify Rate Limit] Throttled. Backing off for ${retryAfter}s (attempt ${attempt}/${retries})`);
        await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
        continue;
      }

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Shopify HTTP ${response.status}: ${errorText}`);
      }

      const json = await response.json();

      if (json.errors && json.errors.length > 0) {
        const errorMsg = json.errors.map(e => e.message).join(' | ');
        throw new Error(`Shopify GraphQL Error: ${errorMsg}`);
      }

      return json.data;
    } catch (err) {
      if (attempt === retries) throw err;
      console.warn(`[Shopify Retry] Attempt ${attempt} failed: ${err.message}. Retrying in 1.5s...`);
      await new Promise(resolve => setTimeout(resolve, 1500 * attempt));
    }
  }
}

/**
 * Get primary store location ID for inventory updates
 */
export async function getPrimaryLocationId() {
  if (primaryLocationId) return primaryLocationId;

  const query = `
    query {
      locations(first: 5) {
        nodes {
          id
        }
      }
    }
  `;

  const data = await shopifyGraphQL(query);
  const locations = data?.locations?.nodes || [];
  const primary = locations[0];

  if (!primary) {
    throw new Error('Could not find any inventory location in Shopify store.');
  }

  primaryLocationId = primary.id;
  return primaryLocationId;
}

/**
 * Get the Online Store publication ID (requires read_publications scope)
 */
export async function getOnlineStorePublicationId() {
  if (onlineStorePublicationId) return onlineStorePublicationId;

  const query = `
    query {
      publications(first: 10) {
        nodes {
          id
          name
        }
      }
    }
  `;

  const data = await shopifyGraphQL(query, {}, 1);
  const pubs = data?.publications?.nodes || [];
  const onlineStore = pubs.find(p => p.name === 'Online Store') || pubs[0];
  if (!onlineStore) {
    throw new Error('Could not find Online Store publication in Shopify.');
  }

  onlineStorePublicationId = onlineStore.id;
  return onlineStorePublicationId;
}

/**
 * Publish a Shopify product to the Online Store sales channel (requires write_publications scope)
 */
export async function publishProductToOnlineStore(productId) {
  try {
    const pubId = await getOnlineStorePublicationId();
    const mutation = `
      mutation publishablePublish($id: ID!, $input: [PublicationInput!]!) {
        publishablePublish(id: $id, input: $input) {
          publishable {
            availablePublicationsCount {
              count
            }
          }
          userErrors {
            field
            message
          }
        }
      }
    `;

    const res = await shopifyGraphQL(mutation, {
      id: productId,
      input: [{ publicationId: pubId }]
    }, 1);

    const errors = res?.publishablePublish?.userErrors || [];
    if (errors.length > 0) {
      console.warn(`[Publish Warning on ${productId}]:`, errors);
      return false;
    }
    return true;
  } catch (err) {
    console.warn(`[Publish Skipped on ${productId}]: ${err.message}`);
    return false;
  }
}

/**
 * Find an existing Shopify product by design tag or variant SKU (prevents duplicates on DB reset)
 */
export async function findShopifyProductByDesign(designno, firstSku) {
  const query = `
    query($q: String!) {
      products(first: 10, query: $q) {
        nodes {
          id
          handle
          tags
          variants(first: 50) {
            nodes {
              id
              sku
              price
              inventoryItem {
                id
              }
            }
          }
        }
      }
    }
  `;

  if (designno) {
    const exactTag = `design:${designno}`;
    const byTag = await shopifyGraphQL(query, { q: `tag:'${exactTag}'` });
    const foundByTag = (byTag?.products?.nodes || []).find(p => (p.tags || []).includes(exactTag));
    if (foundByTag) return foundByTag;
  }

  if (firstSku) {
    const bySku = await shopifyGraphQL(query, { q: `sku:'${firstSku}'` });
    const foundBySku = (bySku?.products?.nodes || []).find(p =>
      (p.variants?.nodes || []).some(v => v.sku === firstSku)
    );
    if (foundBySku) return foundBySku;
  }

  return null;
}

/**
 * Bulk update Shopify inventory quantities for variants
 */
export async function bulkUpdateInventoryQuantities(stockUpdates = []) {
  const valid = stockUpdates.filter(s => s.shopifyInventoryItemId && typeof s.newStock === 'number');
  if (valid.length === 0) return { updatedCount: 0 };

  const locationId = await getPrimaryLocationId();
  const mutation = `
    mutation inventorySetQuantities($input: InventorySetQuantitiesInput!) {
      inventorySetQuantities(input: $input) {
        inventoryAdjustmentGroup {
          reason
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  let updatedCount = 0;
  // Batch in chunks of 100
  for (let i = 0; i < valid.length; i += 100) {
    const batch = valid.slice(i, i + 100);
    const res = await shopifyGraphQL(mutation, {
      input: {
        name: 'available',
        reason: 'correction',
        ignoreCompareQuantity: true,
        quantities: batch.map(item => ({
          inventoryItemId: item.shopifyInventoryItemId,
          locationId,
          quantity: Math.max(0, Math.floor(item.newStock))
        }))
      }
    });

    const errors = res?.inventorySetQuantities?.userErrors || [];
    if (errors.length > 0) {
      console.error('[Inventory Update Error]:', errors);
    } else {
      updatedCount += batch.length;
    }
  }

  return { updatedCount };
}

/**
 * High-speed bulk price update for variants (Used for rapid Gold Rate updates)
 */
export async function bulkUpdateVariantPrices(priceUpdates = []) {
  if (priceUpdates.length === 0) return { updatedCount: 0 };

  const mutation = `
    mutation productVariantsBulkUpdate($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) {
        productVariants {
          id
          price
          compareAtPrice
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  // Group by productId
  const groupedByProduct = new Map();
  for (const item of priceUpdates) {
    if (!item.shopifyProductId || !item.shopifyVariantId) continue;
    if (!groupedByProduct.has(item.shopifyProductId)) {
      groupedByProduct.set(item.shopifyProductId, []);
    }
    groupedByProduct.get(item.shopifyProductId).push({
      id: item.shopifyVariantId,
      price: item.newPrice.toFixed(2),
      compareAtPrice: item.compareAtPrice ? item.compareAtPrice.toFixed(2) : null
    });
  }

  let totalUpdated = 0;

  for (const [productId, variants] of groupedByProduct.entries()) {
    const res = await shopifyGraphQL(mutation, {
      productId,
      variants
    });

    const userErrors = res?.productVariantsBulkUpdate?.userErrors || [];
    if (userErrors.length > 0) {
      console.error(`[Bulk Price Update Error on ${productId}]:`, userErrors);
    } else {
      totalUpdated += res?.productVariantsBulkUpdate?.productVariants?.length || 0;
    }
  }

  return { updatedCount: totalUpdated };
}

/**
 * Creates a brand new Shopify Product with options, variants, media, and metafields
 */
export async function createShopifyProduct(groupedProduct) {
  const mutation = `
    mutation productCreate($input: ProductInput!, $media: [CreateMediaInput!]) {
      productCreate(input: $input, media: $media) {
        product {
          id
          handle
          variants(first: 50) {
            nodes {
              id
              sku
              inventoryItem {
                id
              }
            }
          }
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  // Build media input
  const mediaInput = groupedProduct.images.map(url => ({
    originalSource: url,
    mediaContentType: 'IMAGE'
  }));

  // Build product options if multi-variant
  const isMultiVariant = groupedProduct.variants.length > 1;
  const input = {
    title: groupedProduct.title,
    descriptionHtml: groupedProduct.descriptionHtml,
    vendor: groupedProduct.vendor,
    productType: groupedProduct.productType,
    status: groupedProduct.status,
    tags: groupedProduct.tags
  };

  if (isMultiVariant) {
    input.productOptions = groupedProduct.optionNames.map(optName => {
      const uniqueVals = [...new Set(
        groupedProduct.variants.map(v => {
          const found = v.optionValues?.find(o => o.optionName === optName);
          return found ? found.name : 'Standard';
        })
      )];
      return {
        name: optName,
        values: uniqueVals.map(name => ({ name }))
      };
    });
  }

  const data = await shopifyGraphQL(mutation, { input, media: mediaInput });
  const userErrors = data?.productCreate?.userErrors || [];

  if (userErrors.length > 0) {
    throw new Error(`Failed to create product ${groupedProduct.designno}: ${userErrors.map(e => e.message).join(', ')}`);
  }

  const createdProduct = data.productCreate.product;

  if (isMultiVariant) {
    const bulkCreateMutation = `
      mutation productVariantsBulkCreate($productId: ID!, $strategy: ProductVariantsBulkCreateStrategy, $variants: [ProductVariantsBulkInput!]!) {
        productVariantsBulkCreate(productId: $productId, strategy: $strategy, variants: $variants) {
          productVariants {
            id
            sku
            price
            inventoryItem {
              id
            }
          }
          userErrors {
            field
            message
          }
        }
      }
    `;

    const variantsInput = groupedProduct.variants.map(v => ({
      price: v.price.toFixed(2),
      compareAtPrice: v.compareAtPrice ? v.compareAtPrice.toFixed(2) : null,
      optionValues: v.optionValues,
      inventoryItem: {
        sku: v.sku,
        tracked: true
      }
    }));

    const bulkCreateRes = await shopifyGraphQL(bulkCreateMutation, {
      productId: createdProduct.id,
      strategy: 'REMOVE_STANDALONE_VARIANT',
      variants: variantsInput
    });

    const bulkErrs = bulkCreateRes?.productVariantsBulkCreate?.userErrors || [];
    if (bulkErrs.length > 0) {
      console.warn(`[Multi-Variant Create Warning on ${groupedProduct.designno}]:`, bulkErrs);
    }
    if (bulkCreateRes?.productVariantsBulkCreate?.productVariants?.length) {
      createdProduct.variants.nodes = bulkCreateRes.productVariantsBulkCreate.productVariants;
    }
  } else {
    const initialVariant = createdProduct.variants?.nodes?.[0];
    if (initialVariant && groupedProduct.variants.length > 0) {
      const firstVar = groupedProduct.variants[0];
      const updateMutation = `
        mutation productVariantsBulkUpdate($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
          productVariantsBulkUpdate(productId: $productId, variants: $variants) {
            productVariants {
              id
              sku
              price
              inventoryItem {
                id
              }
            }
            userErrors {
              field
              message
            }
          }
        }
      `;

      const bulkUpdateRes = await shopifyGraphQL(updateMutation, {
        productId: createdProduct.id,
        variants: [
          {
            id: initialVariant.id,
            price: firstVar.price.toFixed(2),
            compareAtPrice: firstVar.compareAtPrice ? firstVar.compareAtPrice.toFixed(2) : null,
            inventoryItem: {
              sku: firstVar.sku,
              tracked: true
            }
          }
        ]
      });

      const updatedNode = bulkUpdateRes?.productVariantsBulkUpdate?.productVariants?.[0];
      if (updatedNode) {
        initialVariant.sku = updatedNode.sku;
        initialVariant.price = updatedNode.price;
      }
    }
  }

  // Set initial stock quantities
  const stockItems = [];
  const finalNodes = createdProduct.variants?.nodes || [];
  for (let i = 0; i < groupedProduct.variants.length; i++) {
    const v = groupedProduct.variants[i];
    const node = finalNodes.find(n => n.sku === v.sku) || finalNodes[i];
    if (node?.inventoryItem?.id) {
      stockItems.push({
        shopifyInventoryItemId: node.inventoryItem.id,
        newStock: v.stock
      });
    }
  }
  if (stockItems.length > 0) {
    await bulkUpdateInventoryQuantities(stockItems);
  }

  // Publish active products to Online Store sales channel automatically
  if (groupedProduct.status === 'ACTIVE') {
    await publishProductToOnlineStore(createdProduct.id);
  }

  // Ensure media order (1, 2, 3...) and link variant-specific media IDs if present
  await reorderProductMediaAndAssignVariants(createdProduct.id, groupedProduct).catch(err => {
    console.warn(`[Media Order/Variant Link Warning on ${groupedProduct.designno}]:`, err.message);
  });

  return createdProduct;
}

/**
 * Updates an existing Shopify Product's title, description, tags, status, and adds any new images
 */
export async function updateShopifyProduct(shopifyProductId, groupedProduct, oldImageUrls = []) {
  const mutation = `
    mutation productUpdate($input: ProductInput!) {
      productUpdate(input: $input) {
        product {
          id
          title
          status
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  const input = {
    id: shopifyProductId,
    title: groupedProduct.title,
    descriptionHtml: groupedProduct.descriptionHtml,
    vendor: groupedProduct.vendor,
    productType: groupedProduct.productType,
    status: groupedProduct.status,
    tags: groupedProduct.tags
  };

  const data = await shopifyGraphQL(mutation, { input });
  const userErrors = data?.productUpdate?.userErrors || [];
  if (userErrors.length > 0) {
    throw new Error(`Failed to update product ${groupedProduct.designno}: ${userErrors.map(e => e.message).join(', ')}`);
  }

  // Attach any newly added images that weren't in oldImageUrls
  const oldSet = new Set(oldImageUrls);
  const newImages = groupedProduct.images.filter(url => !oldSet.has(url));
  if (newImages.length > 0) {
    const mediaMutation = `
      mutation productCreateMedia($productId: ID!, $media: [CreateMediaInput!]!) {
        productCreateMedia(productId: $productId, media: $media) {
          mediaUserErrors {
            field
            message
          }
        }
      }
    `;
    await shopifyGraphQL(mediaMutation, {
      productId: shopifyProductId,
      media: newImages.map(url => ({
        originalSource: url,
        mediaContentType: 'IMAGE'
      }))
    });
  }

  if (groupedProduct.status === 'ACTIVE') {
    await publishProductToOnlineStore(shopifyProductId);
  }

  await reorderProductMediaAndAssignVariants(shopifyProductId, groupedProduct).catch(err => {
    console.warn(`[Media Order/Variant Link Warning on ${groupedProduct.designno}]:`, err.message);
  });

  return data?.productUpdate?.product;
}

/**
 * Syncs missing variants onto an existing Shopify product (handles converting Default Title -> Color/Purity/Diamond/Size)
 */
export async function syncExistingProductVariants(shopifyProductId, groupedProduct) {
  const fetchQuery = `
    query($id: ID!) {
      product(id: $id) {
        id
        options {
          id
          name
          optionValues {
            id
            name
          }
        }
        variants(first: 100) {
          nodes {
            id
            sku
            price
            selectedOptions {
              name
              value
            }
            inventoryItem {
              id
            }
          }
        }
      }
    }
  `;

  const prodData = await shopifyGraphQL(fetchQuery, { id: shopifyProductId });
  const liveProd = prodData?.product;
  if (!liveProd) {
    throw new Error(`Shopify product ${shopifyProductId} not found for variant sync`);
  }

  let liveOptions = liveProd.options || [];
  let liveVariants = liveProd.variants?.nodes || [];

  const existingBySku = new Map();
  for (const lv of liveVariants) {
    if (lv.sku) existingBySku.set(lv.sku, lv);
  }

  const targetSkus = new Set(groupedProduct.variants.map(v => v.sku));
  const missingVariants = groupedProduct.variants.filter(v => !existingBySku.has(v.sku));
  const staleVariants = liveVariants.filter(lv => !lv.sku || !targetSkus.has(lv.sku));

  // Check if option structure, option values, or variant membership changed (including Size added OR stale variants removed)
  const liveOptNames = liveOptions.map(o => o.name);
  const targetOptNames = groupedProduct.optionNames || [];
  const optionsStructureChanged =
    liveOptNames.length !== targetOptNames.length ||
    targetOptNames.some((name, idx) => liveOptNames[idx] !== name);

  const optionValueChanged = groupedProduct.variants.some(v => {
    const lv = existingBySku.get(v.sku);
    if (!lv) return false;
    return targetOptNames.some(optName => {
      const targetVal = v.optionValues?.find(o => o.optionName === optName)?.name || 'Standard';
      const liveVal = (lv.selectedOptions || []).find(o => o.name === optName)?.value;
      return liveVal !== targetVal;
    });
  });

  if (optionsStructureChanged || optionValueChanged || staleVariants.length > 0) {
    console.log(
      `[Variant Mirror -> productSet] Syncing ${groupedProduct.designno}: target=${groupedProduct.variants.length} (${targetOptNames.join(' / ')}), removing ${staleVariants.length} stale...`
    );

    const isSingleVariant = groupedProduct.variants.length === 1;
    const productOptions = isSingleVariant
      ? [{ name: 'Title', values: [{ name: 'Default Title' }] }]
      : targetOptNames.map(optName => {
          const vals = [...new Set(
            groupedProduct.variants.map(v => v.optionValues?.find(o => o.optionName === optName)?.name || 'Standard')
          )];
          return {
            name: optName,
            values: vals.map(name => ({ name }))
          };
        });

    const variantsSetInput = groupedProduct.variants.map(v => {
      const base = {
        price: v.price.toFixed(2),
        compareAtPrice: v.compareAtPrice ? v.compareAtPrice.toFixed(2) : null,
        sku: v.sku,
        inventoryItem: { tracked: true },
        optionValues: isSingleVariant
          ? [{ optionName: 'Title', name: 'Default Title' }]
          : targetOptNames.map(optName => {
              const match = v.optionValues?.find(o => o.optionName === optName);
              return {
                optionName: optName,
                name: match ? match.name : 'Standard'
              };
            })
      };
      return base;
    });

    const setMutation = `
      mutation productSet($input: ProductSetInput!, $synchronous: Boolean!) {
        productSet(input: $input, synchronous: $synchronous) {
          product {
            id
            variants(first: 100) {
              nodes {
                id
                sku
                price
                inventoryItem {
                  id
                }
              }
            }
          }
          userErrors {
            field
            message
          }
        }
      }
    `;

    const setRes = await shopifyGraphQL(setMutation, {
      synchronous: true,
      input: {
        id: shopifyProductId,
        productOptions,
        variants: variantsSetInput
      }
    });

    const setErrs = setRes?.productSet?.userErrors || [];
    if (setErrs.length > 0) {
      throw new Error(`productSet sync failed on ${groupedProduct.designno}: ${setErrs.map(e => e.message).join(', ')}`);
    }

    const finalNodes = setRes?.productSet?.product?.variants?.nodes || [];
    const stockItems = [];
    const breakupMetafields = [];
    for (const v of groupedProduct.variants) {
      const node = finalNodes.find(n => n.sku === v.sku);
      if (node?.inventoryItem?.id) {
        stockItems.push({
          shopifyInventoryItemId: node.inventoryItem.id,
          newStock: v.stock
        });
      }
      if (node?.id) {
        breakupMetafields.push(...buildVariantJewelleryMetafields(node.id, v));
      }
    }
    if (stockItems.length > 0) {
      await bulkUpdateInventoryQuantities(stockItems);
    }
    if (breakupMetafields.length > 0) {
      await batchSetMetafields(breakupMetafields);
    }
    await reorderProductMediaAndAssignVariants(shopifyProductId, groupedProduct).catch(err => {
      console.warn(`[Media Re-Link Warning on ${groupedProduct.designno}]:`, err.message);
    });

    return {
      variantNodes: finalNodes,
      createdNodes: finalNodes,
      createdCount: missingVariants.length,
      removedCount: staleVariants.length
    };
  }

  if (missingVariants.length === 0) {
    return { variantNodes: liveVariants, createdCount: 0, removedCount: 0 };
  }

  // Ensure product has the required options before creating missing variants
  const isDefaultTitleOnly = liveOptions.length === 1 && liveOptions[0].name === 'Title';
  const existingOptNames = new Set(liveOptions.map(o => o.name));
  const optionsToCreate = isDefaultTitleOnly
    ? groupedProduct.optionNames
    : groupedProduct.optionNames.filter(name => !existingOptNames.has(name));

  if (optionsToCreate.length > 0) {
    // Match the first existing Shopify variant to its Optigo variant so LEAVE_AS_IS assigns its exact option values
    const firstLive = liveVariants[0];
    const matchedOptigo = (firstLive?.sku && groupedProduct.variants.find(v => v.sku === firstLive.sku))
      || groupedProduct.variants[0];

    const optionsInput = optionsToCreate.map(optName => {
      const preferredVal = matchedOptigo?.optionValues?.find(o => o.optionName === optName)?.name;
      const allVals = [...new Set(
        groupedProduct.variants.map(v => v.optionValues?.find(o => o.optionName === optName)?.name || 'Standard')
      )];
      const ordered = preferredVal
        ? [preferredVal, ...allVals.filter(val => val !== preferredVal)]
        : allVals;

      return {
        name: optName,
        values: ordered.map(name => ({ name }))
      };
    });

    const optCreateMutation = `
      mutation productOptionsCreate($productId: ID!, $options: [OptionCreateInput!]!, $variantStrategy: ProductOptionCreateVariantStrategy) {
        productOptionsCreate(productId: $productId, options: $options, variantStrategy: $variantStrategy) {
          product {
            id
            options {
              id
              name
            }
          }
          userErrors {
            field
            message
          }
        }
      }
    `;

    const optRes = await shopifyGraphQL(optCreateMutation, {
      productId: shopifyProductId,
      options: optionsInput,
      variantStrategy: 'LEAVE_AS_IS'
    });

    const optErrs = optRes?.productOptionsCreate?.userErrors || [];
    if (optErrs.length > 0) {
      throw new Error(`Failed to add options on ${groupedProduct.designno}: ${optErrs.map(e => e.message).join(', ')}`);
    }
  }

  // Create missing variants
  const bulkCreateMutation = `
    mutation productVariantsBulkCreate($productId: ID!, $strategy: ProductVariantsBulkCreateStrategy, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkCreate(productId: $productId, strategy: $strategy, variants: $variants) {
        productVariants {
          id
          sku
          price
          inventoryItem {
            id
          }
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  // Also pass any existing option names that weren't in groupedProduct.optionNames (if product already had different options)
  const refreshedData = await shopifyGraphQL(fetchQuery, { id: shopifyProductId });
  const activeOptionNames = (refreshedData?.product?.options || []).map(o => o.name).filter(n => n !== 'Title');

  const variantsInput = missingVariants.map(v => {
    const optionValues = activeOptionNames.map(optName => {
      const match = v.optionValues?.find(o => o.optionName === optName);
      return {
        optionName: optName,
        name: match ? match.name : 'Standard'
      };
    });

    return {
      price: v.price.toFixed(2),
      compareAtPrice: v.compareAtPrice ? v.compareAtPrice.toFixed(2) : null,
      optionValues,
      inventoryItem: {
        sku: v.sku,
        tracked: true
      }
    };
  });

  const bulkRes = await shopifyGraphQL(bulkCreateMutation, {
    productId: shopifyProductId,
    strategy: 'PRESERVE_STANDALONE_VARIANT',
    variants: variantsInput
  });

  const bulkErrs = bulkRes?.productVariantsBulkCreate?.userErrors || [];
  if (bulkErrs.length > 0) {
    throw new Error(`Failed to create new variants on ${groupedProduct.designno}: ${bulkErrs.map(e => e.message).join(', ')}`);
  }

  const createdNodes = bulkRes?.productVariantsBulkCreate?.productVariants || [];

  // Set stock quantities for newly created variants
  const stockItems = [];
  for (const v of missingVariants) {
    const node = createdNodes.find(n => n.sku === v.sku);
    if (node?.inventoryItem?.id) {
      stockItems.push({
        shopifyInventoryItemId: node.inventoryItem.id,
        newStock: v.stock
      });
    }
  }
  if (stockItems.length > 0) {
    await bulkUpdateInventoryQuantities(stockItems);
  }

  return {
    variantNodes: [...liveVariants, ...createdNodes],
    createdNodes,
    createdCount: createdNodes.length
  };
}

/**
 * List Shopify products (with variants) matching a query (e.g. "tag:OptigoSynced")
 */
export async function listShopifyProducts(searchQuery = 'tag:OptigoSynced') {
  const products = [];
  let cursor = null;
  let hasNext = true;

  const query = `
    query($q: String!, $cursor: String) {
      products(first: 50, query: $q, after: $cursor) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          id
          title
          handle
          tags
          variants(first: 20) {
            nodes {
              id
              sku
              price
              inventoryItem {
                id
              }
            }
          }
        }
      }
    }
  `;

  while (hasNext) {
    const data = await shopifyGraphQL(query, { q: searchQuery, cursor });
    const conn = data?.products;
    if (!conn) break;
    products.push(...(conn.nodes || []));
    hasNext = conn.pageInfo?.hasNextPage || false;
    cursor = conn.pageInfo?.endCursor || null;
  }

  return products;
}

/**
 * Delete a Shopify product by ID
 */
export async function deleteShopifyProduct(productId) {
  const mutation = `
    mutation productDelete($input: ProductDeleteInput!) {
      productDelete(input: $input) {
        deletedProductId
        userErrors {
          field
          message
        }
      }
    }
  `;

  const data = await shopifyGraphQL(mutation, { input: { id: productId } });
  const errs = data?.productDelete?.userErrors || [];
  if (errs.length > 0) {
    throw new Error(`Delete failed for ${productId}: ${errs.map(e => e.message).join(', ')}`);
  }
  return data?.productDelete?.deletedProductId;
}

/**
 * Builds structured Price Breakup JSON & individual jewellery metafields for a variant
 */
export function buildVariantJewelleryMetafields(shopifyVariantId, v) {
  const goldAmount = Number(v.goldamount) || 0;
  const diamondAmount = Number(v.diamondamount) || 0;
  const colorstoneAmount = Number(v.colorstoneamount) || 0;
  const miscAmount = Number(v.miscamount) || 0;
  const otherCharge = Number(v.othercharge) || 0;
  const miscOtherAmount = Number((miscAmount + otherCharge).toFixed(2));
  const makingCharge = Number(v.makingcharge) || 0;
  const componentSum = Number((goldAmount + diamondAmount + colorstoneAmount + miscOtherAmount + makingCharge).toFixed(2));
  const subtotal = Number(v.price) > 0 ? Number(v.price) : componentSum;
  const taxRate = 3;
  const taxAmount = Number(v.taxamount) > 0
    ? Number(v.taxamount)
    : Number((subtotal * (taxRate / 100)).toFixed(2));
  const totalWithTax = Number((subtotal + taxAmount).toFixed(2));

  const breakup = {
    diamond_amount: Number(diamondAmount.toFixed(2)),
    gold_amount: Number(goldAmount.toFixed(2)),
    colorstone_amount: Number(colorstoneAmount.toFixed(2)),
    misc_amount: Number(miscAmount.toFixed(2)),
    other_charge: Number(otherCharge.toFixed(2)),
    misc_other_amount: miscOtherAmount,
    making_charge: Number(makingCharge.toFixed(2)),
    subtotal: Number(subtotal.toFixed(2)),
    tax_rate: taxRate,
    tax_amount: Number(taxAmount.toFixed(2)),
    total_with_tax: totalWithTax,
    gst_state: 'Uttar Pradesh',
    tax_mode: 'exclusive',
    hsn_code: '71131910',
    gross_wt: Number(v.grosswt) || 0,
    net_wt: Number(v.metalwt) || 0,
    purity: v.purity || '',
    color: v.color || '',
    diamond_spec: v.diamondSpec || ''
  };

  return [
    { ownerId: shopifyVariantId, namespace: 'jewellery', key: 'price_breakup', value: JSON.stringify(breakup), type: 'json' },
    { ownerId: shopifyVariantId, namespace: 'jewellery', key: 'gross_weight', value: `${v.grosswt || 0} g`, type: 'single_line_text_field' },
    { ownerId: shopifyVariantId, namespace: 'jewellery', key: 'net_gold_weight', value: `${v.metalwt || 0} g`, type: 'single_line_text_field' },
    { ownerId: shopifyVariantId, namespace: 'jewellery', key: 'gold_price', value: `₹${goldAmount}`, type: 'single_line_text_field' },
    { ownerId: shopifyVariantId, namespace: 'jewellery', key: 'making_charge', value: `₹${makingCharge}`, type: 'single_line_text_field' },
    { ownerId: shopifyVariantId, namespace: 'compliance', key: 'hsn_code', value: '71131910', type: 'single_line_text_field' }
  ];
}

/**
 * Batches metafieldsSet mutations (Shopify allows max 25 metafields per call)
 */
export async function batchSetMetafields(allMetafields = []) {
  if (!allMetafields.length) return { updated: 0 };
  const mutation = `
    mutation metafieldsSet($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields { id key }
        userErrors { field message }
      }
    }
  `;

  let updated = 0;
  const CHUNK = 25;
  for (let i = 0; i < allMetafields.length; i += CHUNK) {
    const slice = allMetafields.slice(i, i + CHUNK);
    const data = await shopifyGraphQL(mutation, { metafields: slice });
    const errs = data?.metafieldsSet?.userErrors || [];
    if (errs.length > 0) {
      console.warn(`[Metafields Batch Warning]:`, errs);
    }
    updated += data?.metafieldsSet?.metafields?.length || 0;
  }
  return { updated };
}

/**
 * Reorders live Shopify product media into exact URL sequence (1, 2, 3...) via productReorderMedia
 * and assigns variant-specific mediaIds (matched by trailing variant name/color in filename) to variants.
 */
export async function reorderProductMediaAndAssignVariants(shopifyProductId, groupedProduct = null) {
  const query = `
    query($id: ID!) {
      product(id: $id) {
        id
        title
        media(first: 50) {
          nodes {
            id
            mediaContentType
            ... on MediaImage {
              image { url }
            }
          }
        }
        variants(first: 100) {
          nodes {
            id
            sku
            selectedOptions { name value }
            media(first: 1) {
              nodes { id }
            }
          }
        }
      }
    }
  `;

  const data = await shopifyGraphQL(query, { id: shopifyProductId });
  const prod = data?.product;
  if (!prod) return { reordered: false, variantsLinked: 0 };

  const mediaNodes = (prod.media?.nodes || []).filter(m => m.image?.url);
  if (mediaNodes.length === 0) return { reordered: false, variantsLinked: 0 };

  const primaryColor = groupedProduct?.variants?.[0]?.color || '';
  const decorated = mediaNodes.map((m, idx) => ({
    node: m,
    meta: parseImageMeta(m.image.url),
    originalIndex: idx
  }));

  const sorted = [...decorated].sort((a, b) => {
    const aGroup = !a.meta.hasVariantHint ? 0 : (primaryColor && a.meta.normalizedColor === primaryColor ? 1 : 2);
    const bGroup = !b.meta.hasVariantHint ? 0 : (primaryColor && b.meta.normalizedColor === primaryColor ? 1 : 2);
    if (aGroup !== bGroup) return aGroup - bGroup;
    if (aGroup === 2 && a.meta.rawVariantHint.toLowerCase() !== b.meta.rawVariantHint.toLowerCase()) {
      return a.meta.rawVariantHint.localeCompare(b.meta.rawVariantHint);
    }
    if (a.meta.seq !== b.meta.seq) return a.meta.seq - b.meta.seq;
    return a.originalIndex - b.originalIndex;
  });

  const needsReorder = sorted.some((entry, newPos) => entry.originalIndex !== newPos);
  let reordered = false;

  if (needsReorder) {
    const moves = sorted.map((entry, newPos) => ({
      id: entry.node.id,
      newPosition: String(newPos)
    }));

    const reorderMutation = `
      mutation productReorderMedia($id: ID!, $moves: [MoveInput!]!) {
        productReorderMedia(id: $id, moves: $moves) {
          job { id }
          mediaUserErrors { field message }
        }
      }
    `;

    const reorderRes = await shopifyGraphQL(reorderMutation, { id: shopifyProductId, moves });
    const errs = reorderRes?.productReorderMedia?.mediaUserErrors || [];
    if (errs.length > 0) {
      console.warn(`[productReorderMedia Warning on ${shopifyProductId}]:`, errs);
    } else {
      reordered = true;
    }
  }

  // Link variant-specific images (only when media filenames actually contain variant hints!)
  const hasAnyVariantMedia = sorted.some(s => s.meta.hasVariantHint);
  let variantsLinked = 0;

  if (hasAnyVariantMedia) {
    const sortedUrls = sorted.map(s => s.node.image.url);
    const urlToMediaId = new Map(sorted.map(s => [s.node.image.url, s.node.id]));
    const variantUpdates = [];

    for (const sv of (prod.variants?.nodes || [])) {
      const optMap = Object.fromEntries((sv.selectedOptions || []).map(o => [o.name.toLowerCase(), o.value]));
      const gVar = groupedProduct?.variants?.find(v => v.sku === sv.sku);
      const bestUrl = findBestImageForVariant(sortedUrls, {
        color: gVar?.color || optMap.color || optMap.colour || '',
        purity: gVar?.purity || optMap.purity || '',
        size: gVar?.size || optMap.size || '',
        articleno: sv.sku || ''
      });
      const targetMediaId = bestUrl ? urlToMediaId.get(bestUrl) : null;
      const currentMediaId = sv.media?.nodes?.[0]?.id || null;

      if (targetMediaId && targetMediaId !== currentMediaId) {
        variantUpdates.push({ id: sv.id, mediaId: targetMediaId });
      }
    }

    if (variantUpdates.length > 0) {
      const linkMutation = `
        mutation productVariantsBulkUpdate($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
          productVariantsBulkUpdate(productId: $productId, variants: $variants) {
            productVariants { id }
            userErrors { field message }
          }
        }
      `;
      const linkRes = await shopifyGraphQL(linkMutation, {
        productId: shopifyProductId,
        variants: variantUpdates
      });
      const errs = linkRes?.productVariantsBulkUpdate?.userErrors || [];
      if (errs.length > 0) {
        console.warn(`[Variant Media Link Warning on ${shopifyProductId}]:`, errs);
      } else {
        variantsLinked = variantUpdates.length;
      }
    }
  }

  return { reordered, variantsLinked };
}

/**
 * Sets jewellery metafields (Gold Specs, Diamond Specs, Making Charges, HSN)
 */
export async function setJewelleryMetafields(ownerId, metafieldsList) {
  const mutation = `
    mutation metafieldsSet($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields {
          id
          key
          value
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  const formatted = metafieldsList.map(m => ({
    ownerId,
    namespace: m.namespace || 'jewellery',
    key: m.key,
    value: String(m.value),
    type: m.type || 'single_line_text_field'
  }));

  const data = await shopifyGraphQL(mutation, { metafields: formatted });
  return data?.metafieldsSet;
}

