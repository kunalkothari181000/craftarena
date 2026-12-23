import {
  normalizeMetalColor,
  normalizeMetalQuality,
  normalizeSubcategory,
  generateProductTitle,
  generateProductDescriptionHtml,
  parseImageUrls,
  parseVideoUrls
} from './normalizer.js';

export function groupProductsByDesign(items = []) {
  const grouped = new Map();

  for (const item of items) {
    if (!item.designno) continue;
    const designNo = item.designno.trim();

    if (!grouped.has(designNo)) {
      grouped.set(designNo, {
        designno: designNo,
        items: []
      });
    }

    grouped.get(designNo).items.push(item);
  }

  const result = [];

  for (const [designNo, group] of grouped.entries()) {
    // Sort articles so -001 comes first and keeps clean option labels
    group.items.sort((a, b) => (a.articleno || '').localeCompare(b.articleno || '', undefined, { numeric: true }));
    const primaryItem = group.items[0];
    const title = generateProductTitle(primaryItem);
    const descriptionHtml = generateProductDescriptionHtml(primaryItem, group.items);

    // Collect all unique images
    const allImages = [];
    const imageSet = new Set();
    for (const item of group.items) {
      const urls = parseImageUrls(item.imagesrc);
      for (const u of urls) {
        if (!imageSet.has(u)) {
          imageSet.add(u);
          allImages.push(u);
        }
      }
    }

    // Collect all unique videos
    const allVideos = [];
    const videoSet = new Set();
    for (const item of group.items) {
      const urls = parseVideoUrls(item.videosrc);
      for (const u of urls) {
        if (!videoSet.has(u)) {
          videoSet.add(u);
          allVideos.push(u);
        }
      }
    }

    // Determine tags (skip placeholder 'default' values)
    const tags = new Set();
    const isRealVal = val => val && val.trim() && val.trim().toLowerCase() !== 'default';
    if (isRealVal(primaryItem.collection)) tags.add(`Collection: ${primaryItem.collection.trim()}`);
    if (isRealVal(primaryItem.category)) tags.add(`Category: ${primaryItem.category.trim()}`);
    if (isRealVal(primaryItem.subcategory)) {
      tags.add(`Subcategory: ${normalizeSubcategory(primaryItem.subcategory)}`);
    }
    if (isRealVal(primaryItem.style)) tags.add(`Style: ${primaryItem.style.trim()}`);
    if (isRealVal(primaryItem.occassion)) tags.add(`Occasion: ${primaryItem.occassion.trim()}`);
    if (isRealVal(primaryItem.gender)) tags.add(`Gender: ${primaryItem.gender.trim()}`);
    if (isRealVal(primaryItem.producttype)) tags.add(primaryItem.producttype.trim());
    if (isRealVal(primaryItem.metaltype)) tags.add(primaryItem.metaltype.trim());
    tags.add(`design:${designNo}`);
    tags.add('OptigoSynced');

    // Build variants (supports both single jewllerysize per article AND comma-separated sizes like "10, 12, 14")
    const variants = [];
    for (const item of group.items) {
      const color = normalizeMetalColor(item.metalcolor);
      const purity = normalizeMetalQuality(item.metalquality);
      const rawSizeStr = String(item.jewllerysize ?? item.jewellerysize ?? '').trim();
      const parsedSizes = rawSizeStr
        ? rawSizeStr.split(',').map(s => s.trim()).filter(s => s && s.toLowerCase() !== 'default' && s !== '-Select-')
        : [''];
      const sizeList = parsedSizes.length > 0 ? parsedSizes : [''];

      const diamondSpec = [item.defaultdiamondquality, item.defaultdiamondcolor]
        .filter(s => s && String(s).trim())
        .map(s => String(s).trim())
        .join(' ');

      // Find matching image for variant by color hint if available
      let matchingImage = null;
      const upperColor = (item.metalcolor || '').toUpperCase();
      if (upperColor) {
        matchingImage = allImages.find(imgUrl =>
          imgUrl.toUpperCase().includes(`~${upperColor}`) ||
          imgUrl.toUpperCase().includes(upperColor)
        );
      }
      if (!matchingImage && allImages.length > 0) {
        matchingImage = allImages[0];
      }

      const price = item.saleprice ? Number(item.saleprice) : (item.price ? Number(item.price) : 0);
      const mrp = item.mrp ? Number(item.mrp) : 0;
      const compareAtPrice = mrp > price ? mrp : null;
      const stock = typeof item.stockquantity === 'number' ? item.stockquantity : (item.instock ? 1 : 0);

      for (const sizeVal of sizeList) {
        const baseArticle = item.articleno.trim();
        const variantKey = sizeList.length > 1 && sizeVal ? `${baseArticle}-S${sizeVal}` : baseArticle;

        variants.push({
          articleno: variantKey,
          baseArticleno: baseArticle,
          designno: designNo,
          sku: variantKey,
          color,
          purity,
          size: sizeVal,
          diamondSpec,
          price,
          compareAtPrice,
          stock,
          matchingImage,
          goldamount: Number(item.goldamount) || 0,
          diamondamount: Number(item.diamondamount) || 0,
          colorstoneamount: Number(item.colorstoneamount) || 0,
          miscamount: Number(item.miscamount) || 0,
          othercharge: Number(item.othercharge) || 0,
          makingcharge: Number(item.makingcharge) || 0,
          taxamount: Number(item.taxamount) || 0,
          grosswt: Number(item.grosswt) || 0,
          metalwt: Number(item.metalwt) || 0,
          diamond: item.diamond || '',
          centerstone: item.centerstone || '',
          colorstone: item.colorstone || '',
          taxdata: item.taxdata || '',
          updated_at: item.updated_at || new Date().toISOString()
        });
      }
    }

    // Determine dynamic Shopify options (max 3 allowed by Shopify)
    const distinctDiamonds = new Set(variants.map(v => v.diamondSpec).filter(Boolean));
    const hasVaryingDiamonds = distinctDiamonds.size > 1;
    const hasSizes = variants.some(v => v.size && v.size.length > 0);

    let optionNames = ['Color', 'Purity'];
    if (hasVaryingDiamonds && hasSizes) {
      // Combine Purity & Diamond into Option 2 to stay within Shopify's 3-option limit
      optionNames = ['Color', 'Purity / Diamond', 'Size'];
    } else if (hasVaryingDiamonds) {
      optionNames = ['Color', 'Purity', 'Diamond'];
    } else if (hasSizes) {
      optionNames = ['Color', 'Purity', 'Size'];
    }

    // Assign optionValues to each variant & disambiguate if two articles share identical attributes
    const seenKeys = new Set();
    for (const v of variants) {
      const vals = [];
      for (const optName of optionNames) {
        if (optName === 'Color') vals.push({ optionName: 'Color', name: v.color || 'Default' });
        else if (optName === 'Purity') vals.push({ optionName: 'Purity', name: v.purity || 'Default' });
        else if (optName === 'Purity / Diamond') {
          const combined = [v.purity, v.diamondSpec].filter(Boolean).join(' · ') || 'Standard';
          vals.push({ optionName: 'Purity / Diamond', name: combined });
        } else if (optName === 'Diamond') {
          vals.push({ optionName: 'Diamond', name: v.diamondSpec || 'Standard' });
        } else if (optName === 'Size') {
          vals.push({ optionName: 'Size', name: v.size || 'Standard' });
        }
      }

      let key = vals.map(x => x.name).join('||');
      if (seenKeys.has(key)) {
        // Ensure uniqueness in Shopify by appending article code to the last option
        const last = vals[vals.length - 1];
        last.name = `${last.name} (${v.articleno})`;
        key = vals.map(x => x.name).join('||');
      }
      seenKeys.add(key);
      v.optionValues = vals;
    }

    result.push({
      designno: designNo,
      title,
      vendor: primaryItem.brand || primaryItem.vendor || 'Jewellery',
      productType: primaryItem.category || primaryItem.producttype || 'Jewellery',
      status: primaryItem.published === 'No' ? 'DRAFT' : 'ACTIVE',
      descriptionHtml,
      tags: Array.from(tags),
      images: allImages,
      videos: allVideos,
      optionNames,
      variants,
      primaryItem
    });
  }

  return result;
}

