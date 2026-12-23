import db from '../db/database.js';

export function findPriceAndStockDiffs(groupedProducts = []) {
  // Load existing variants from DB into map & by designno
  const existingRows = db.prepare(`
    SELECT articleno, designno, shopify_variant_id, shopify_inventory_item_id,
           metalcolor, metalquality, jewllerysize, saleprice, price, stockquantity,
           goldamount, diamondamount, makingcharge, taxamount, updated_at
    FROM variants
  `).all();

  const variantDbMap = new Map();
  const dbVariantsByDesign = new Map();
  for (const row of existingRows) {
    variantDbMap.set(row.articleno, row);
    if (!dbVariantsByDesign.has(row.designno)) dbVariantsByDesign.set(row.designno, []);
    dbVariantsByDesign.get(row.designno).push(row);
  }

  const existingProducts = db.prepare(`SELECT designno, shopify_product_id, title, category, brand, raw_data FROM products`).all();
  const productDbMap = new Map();
  for (const row of existingProducts) {
    productDbMap.set(row.designno, row);
  }

  const priceUpdates = [];
  const stockUpdates = [];
  const newDesigns = [];
  const productInfoUpdates = [];
  const variantSyncDesigns = [];
  const existingDesignsToUpdate = [];
  let unchangedCount = 0;

  for (const group of groupedProducts) {
    const isProductInDb = productDbMap.has(group.designno);
    const existingProduct = productDbMap.get(group.designno);

    if (!isProductInDb || !existingProduct.shopify_product_id) {
      newDesigns.push(group);
      continue;
    }

    // Check if parent product info (title, description, tags, status, images, specs) changed
    let oldRaw = {};
    try {
      oldRaw = existingProduct.raw_data ? JSON.parse(existingProduct.raw_data) : {};
    } catch {
      oldRaw = {};
    }
    const oldStatus = oldRaw.published === 'No' ? 'DRAFT' : 'ACTIVE';
    const infoChanged =
      existingProduct.title !== group.title ||
      existingProduct.category !== group.productType ||
      existingProduct.brand !== group.vendor ||
      oldStatus !== group.status ||
      (oldRaw.description || '') !== (group.primaryItem.description || '') ||
      (oldRaw.collection || '') !== (group.primaryItem.collection || '') ||
      (oldRaw.subcategory || '') !== (group.primaryItem.subcategory || '') ||
      (oldRaw.style || '') !== (group.primaryItem.style || '') ||
      (oldRaw.occassion || '') !== (group.primaryItem.occassion || '') ||
      (oldRaw.gender || '') !== (group.primaryItem.gender || '') ||
      (oldRaw.producttype || '') !== (group.primaryItem.producttype || '') ||
      (oldRaw.imagesrc || '') !== (group.primaryItem.imagesrc || '') ||
      Number(oldRaw.grosswt || 0) !== Number(group.primaryItem.grosswt || 0) ||
      Number(oldRaw.metalwt || 0) !== Number(group.primaryItem.metalwt || 0) ||
      (oldRaw.diamond || '') !== (group.primaryItem.diamond || '') ||
      (oldRaw.colorstone || '') !== (group.primaryItem.colorstone || '');

    if (infoChanged) {
      productInfoUpdates.push({
        design: group,
        shopifyProductId: existingProduct.shopify_product_id,
        oldRaw
      });
    }

    let hasAnyChange = infoChanged;
    let hasNewVariant = false;

    // Detect if any previously synced variants were removed/deactivated in Optigo ERP
    const currentSkus = new Set(group.variants.map(v => v.articleno));
    const priorDesignVars = dbVariantsByDesign.get(group.designno) || [];
    if (priorDesignVars.some(dv => !currentSkus.has(dv.articleno))) {
      hasNewVariant = true;
      hasAnyChange = true;
    }

    for (const v of group.variants) {
      const dbVar = variantDbMap.get(v.articleno);

      if (!dbVar || !dbVar.shopify_variant_id) {
        // Variant is new under existing product
        hasNewVariant = true;
        hasAnyChange = true;
        continue;
      }

      const priceChanged = Math.abs((dbVar.saleprice || dbVar.price || 0) - v.price) > 0.01;
      const stockChanged = (dbVar.stockquantity || 0) !== v.stock;
      const goldChanged = Math.abs((dbVar.goldamount || 0) - v.goldamount) > 0.01;
      const diamondAmtChanged = Math.abs((dbVar.diamondamount || 0) - v.diamondamount) > 0.01;
      const makingChanged = Math.abs((dbVar.makingcharge || 0) - v.makingcharge) > 0.01;
      const optionAttrChanged =
        (dbVar.metalcolor || '').trim() !== (v.color || '').trim() ||
        (dbVar.metalquality || '').trim() !== (v.purity || '').trim() ||
        (dbVar.jewllerysize || '').trim() !== (v.size || '').trim();

      if (optionAttrChanged) {
        hasNewVariant = true;
        hasAnyChange = true;
      }

      if (priceChanged || goldChanged || diamondAmtChanged || makingChanged) {
        priceUpdates.push({
          articleno: v.articleno,
          designno: group.designno,
          shopifyProductId: existingProduct.shopify_product_id,
          shopifyVariantId: dbVar.shopify_variant_id,
          oldPrice: dbVar.saleprice || dbVar.price,
          newPrice: v.price,
          compareAtPrice: v.compareAtPrice,
          goldamount: v.goldamount,
          diamondamount: v.diamondamount,
          makingcharge: v.makingcharge,
          othercharge: v.othercharge,
          taxamount: v.taxamount
        });
        hasAnyChange = true;
      }

      if (stockChanged) {
        stockUpdates.push({
          articleno: v.articleno,
          designno: group.designno,
          shopifyProductId: existingProduct.shopify_product_id,
          shopifyInventoryItemId: dbVar.shopify_inventory_item_id,
          oldStock: dbVar.stockquantity,
          newStock: v.stock
        });
        hasAnyChange = true;
      }

      if (!priceChanged && !stockChanged && !goldChanged) {
        unchangedCount++;
      }
    }

    if (hasNewVariant) {
      variantSyncDesigns.push({
        design: group,
        shopifyProductId: existingProduct.shopify_product_id
      });
    }

    if (hasAnyChange) {
      existingDesignsToUpdate.push(group);
    }
  }

  return {
    priceUpdates,
    stockUpdates,
    newDesigns,
    productInfoUpdates,
    variantSyncDesigns,
    existingDesignsToUpdate,
    unchangedCount,
    totalDesigns: groupedProducts.length
  };
}

/**
 * Updates the local database cache after a sync operation
 */
export function persistProductSync(product, shopifyProductId) {
  const upsertProduct = db.prepare(`
    INSERT INTO products (designno, shopify_product_id, title, category, brand, raw_data, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(designno) DO UPDATE SET
      shopify_product_id = excluded.shopify_product_id,
      title = excluded.title,
      category = excluded.category,
      brand = excluded.brand,
      raw_data = excluded.raw_data,
      updated_at = excluded.updated_at
  `);

  upsertProduct.run(
    product.designno,
    shopifyProductId,
    product.title,
    product.productType,
    product.vendor,
    JSON.stringify(product.primaryItem),
    new Date().toISOString()
  );
}

export function persistVariantSync(v, shopifyVariantId, inventoryItemId = null) {
  const upsertVariant = db.prepare(`
    INSERT INTO variants (
      articleno, designno, shopify_variant_id, shopify_inventory_item_id,
      metalcolor, metalquality, jewllerysize, grosswt, metalwt,
      goldamount, diamondamount, makingcharge, price, saleprice,
      stockquantity, updated_at, last_synced_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(articleno) DO UPDATE SET
      shopify_variant_id = COALESCE(excluded.shopify_variant_id, variants.shopify_variant_id),
      shopify_inventory_item_id = COALESCE(excluded.shopify_inventory_item_id, variants.shopify_inventory_item_id),
      metalcolor = excluded.metalcolor,
      metalquality = excluded.metalquality,
      jewllerysize = excluded.jewllerysize,
      grosswt = excluded.grosswt,
      metalwt = excluded.metalwt,
      goldamount = excluded.goldamount,
      diamondamount = excluded.diamondamount,
      makingcharge = excluded.makingcharge,
      price = excluded.price,
      saleprice = excluded.saleprice,
      stockquantity = excluded.stockquantity,
      updated_at = excluded.updated_at,
      last_synced_at = excluded.last_synced_at
  `);

  upsertVariant.run(
    v.articleno,
    v.designno,
    shopifyVariantId,
    inventoryItemId,
    v.color,
    v.purity,
    v.size,
    v.grosswt,
    v.metalwt,
    v.goldamount,
    v.diamondamount,
    v.makingcharge,
    v.price,
    v.price,
    v.stock,
    v.updated_at,
    new Date().toISOString()
  );
}

