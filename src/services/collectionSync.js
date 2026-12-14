import { shopifyGraphQL, publishProductToOnlineStore } from './shopifyClient.js';
import { normalizeSubcategory } from './normalizer.js';

const isRealVal = val => val && typeof val === 'string' && val.trim() && val.trim().toLowerCase() !== 'default';

/**
 * Builds desired Smart Collection definitions dynamically from live Optigo products
 */
export function buildCollectionDefinitions(groupedProducts = []) {
  const defs = new Map();

  // Master "All Jewellery" collection
  defs.set('all jewellery', {
    title: 'All Jewellery',
    appliedDisjunctively: false,
    rules: [{ column: 'TAG', relation: 'EQUALS', condition: 'OptigoSynced' }]
  });

  for (const group of groupedProducts) {
    const item = group.primaryItem || {};

    // 1. Categories (e.g., Ladies Ring, Gents Ring)
    if (isRealVal(item.category)) {
      const title = item.category.trim();
      const key = title.toLowerCase();
      if (!defs.has(key)) {
        defs.set(key, {
          title,
          appliedDisjunctively: false,
          rules: [{ column: 'TAG', relation: 'EQUALS', condition: `Category: ${title}` }]
        });
      }
    }

    // 2. Optigo Collections (e.g., Soulitaire, Mirage)
    if (isRealVal(item.collection)) {
      const title = item.collection.trim();
      const key = title.toLowerCase();
      if (!defs.has(key)) {
        defs.set(key, {
          title,
          appliedDisjunctively: false,
          rules: [{ column: 'TAG', relation: 'EQUALS', condition: `Collection: ${title}` }]
        });
      }
    }

    // 3. Subcategories (e.g., Engagement, Cocktail, Daily Wear, Band, Astrological)
    if (isRealVal(item.subcategory)) {
      const title = normalizeSubcategory(item.subcategory);
      const key = title.toLowerCase();
      if (!defs.has(key)) {
        if (title === 'Daily Wear') {
          defs.set(key, {
            title,
            appliedDisjunctively: true,
            rules: [
              { column: 'TAG', relation: 'EQUALS', condition: 'Subcategory: Daily Wear' },
              { column: 'TAG', relation: 'EQUALS', condition: 'Subcategory: Daily wear' },
              { column: 'TAG', relation: 'EQUALS', condition: 'Subcategory: Dailywear' }
            ]
          });
        } else {
          defs.set(key, {
            title,
            appliedDisjunctively: false,
            rules: [{ column: 'TAG', relation: 'EQUALS', condition: `Subcategory: ${title}` }]
          });
        }
      }
    }

    // 4. Product Types (e.g., Studded Jewellery, Plain Jewellery)
    if (isRealVal(item.producttype)) {
      const title = item.producttype.trim();
      const key = title.toLowerCase();
      if (!defs.has(key)) {
        defs.set(key, {
          title,
          appliedDisjunctively: false,
          rules: [{ column: 'TAG', relation: 'EQUALS', condition: title }]
        });
      }
    }
  }

  return Array.from(defs.values());
}

/**
 * Fetches existing Shopify collections, creates missing Smart Collections, and publishes them to Online Store
 */
export async function syncAutomatedCollections(groupedProducts = []) {
  const desired = buildCollectionDefinitions(groupedProducts);

  const listQuery = `
    query {
      collections(first: 250) {
        nodes {
          id
          title
          handle
          productsCount {
            count
          }
        }
      }
    }
  `;

  const existingData = await shopifyGraphQL(listQuery);
  const existingNodes = existingData?.collections?.nodes || [];
  const existingByTitle = new Map(existingNodes.map(c => [c.title.trim().toLowerCase(), c]));

  const createMutation = `
    mutation collectionCreate($input: CollectionInput!) {
      collectionCreate(input: $input) {
        collection {
          id
          title
          handle
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  let createdCount = 0;
  let existingCount = 0;

  for (const def of desired) {
    const existing = existingByTitle.get(def.title.toLowerCase());
    if (existing) {
      existingCount++;
      continue;
    }

    const res = await shopifyGraphQL(createMutation, {
      input: {
        title: def.title,
        ruleSet: {
          appliedDisjunctively: def.appliedDisjunctively,
          rules: def.rules
        }
      }
    });

    const userErrors = res?.collectionCreate?.userErrors || [];
    if (userErrors.length > 0) {
      console.warn(`[Collection Warning on "${def.title}"]:`, userErrors);
      continue;
    }

    const created = res?.collectionCreate?.collection;
    if (created?.id) {
      await publishProductToOnlineStore(created.id);
      console.log(`[Collection Created & Published] "${created.title}" (${created.id})`);
      createdCount++;
    }
  }

  return {
    totalDesired: desired.length,
    createdCount,
    existingCount
  };
}
