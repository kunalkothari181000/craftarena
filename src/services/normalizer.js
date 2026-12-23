/**
 * Safe JSON parser that handles edge cases like malformed quotes (e.g., 'type""')
 */
export function safeJsonParse(rawString, fallback = null) {
  if (!rawString || typeof rawString !== 'string') return fallback;
  const trimmed = rawString.trim();
  if (!trimmed || trimmed === '""') return fallback;

  try {
    return JSON.parse(trimmed);
  } catch (err) {
    try {
      // Fix common Optigo typos like `"type"":` or unescaped characters
      const cleaned = trimmed
        .replace(/"type""\s*:/g, '"type":')
        .replace(/\\"/g, '"');
      return JSON.parse(cleaned);
    } catch {
      return fallback;
    }
  }
}

/**
 * Normalizes metal color to consistent, customer-facing values
 */
export function normalizeMetalColor(colorCode) {
  if (!colorCode) return 'Yellow Gold';
  const c = colorCode.trim().toUpperCase();
  if (c === 'Y' || c === 'YELLOW' || c === 'YELLOW GOLD') return 'Yellow Gold';
  if (c === 'R' || c === 'ROSE' || c === 'ROSE GOLD') return 'Rose Gold';
  if (c === 'W' || c === 'WHITE' || c === 'WHITE GOLD') return 'White Gold';
  return colorCode.trim();
}

/**
 * Normalizes metal purity / quality
 */
export function normalizeMetalQuality(qualityCode) {
  if (!qualityCode) return '14K';
  const q = qualityCode.trim().toUpperCase();
  if (q.includes('14')) return '14K';
  if (q.includes('18')) return '18K';
  if (q.includes('22')) return '22K';
  if (q.includes('24')) return '24K';
  if (q.includes('925')) return '925 Silver';
  return qualityCode.trim();
}

/**
 * Normalizes inconsistent ERP subcategory names (e.g. "Dailywear" / "Daily wear" -> "Daily Wear")
 */
export function normalizeSubcategory(sub) {
  if (!sub || typeof sub !== 'string') return '';
  const trimmed = sub.trim();
  const compact = trimmed.toLowerCase().replace(/\s+/g, '');
  if (compact === 'dailywear') return 'Daily Wear';
  return trimmed;
}

/**
 * Generates an automatic clean title if Optigo titleline is blank
 */
export function generateProductTitle(item) {
  if (item.titleline && item.titleline.trim().length > 0) {
    return item.titleline.trim();
  }

  const parts = [];
  if (item.brand && item.brand.trim()) parts.push(item.brand.trim());
  if (item.category && item.category.trim()) {
    parts.push(item.category.trim());
  } else if (item.producttype && item.producttype.trim()) {
    parts.push(item.producttype.trim());
  } else {
    parts.push('Jewellery');
  }

  const name = parts.join(' ');
  return `${name} - ${item.designno}`;
}

/**
 * Generates an elegant HTML specifications table for product detail page
 */
export function generateProductDescriptionHtml(parentItem, variants = []) {
  let html = '';
  if (parentItem.description && parentItem.description.trim()) {
    html += `<div class="product-description">${parentItem.description.trim()}</div>\n<br/>\n`;
  }

  const sample = variants[0] || parentItem;
  const diamonds = safeJsonParse(sample.diamond, []);
  const stones = safeJsonParse(sample.colorstone, []);

  html += `<div class="jewellery-specifications">
  <h3>Product Specifications</h3>
  <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 14px;">
    <tbody>
      <tr style="border-bottom: 1px solid #eee;">
        <td style="padding: 8px 0; font-weight: bold; width: 40%;">Design Code</td>
        <td style="padding: 8px 0;">${parentItem.designno}</td>
      </tr>
      <tr style="border-bottom: 1px solid #eee;">
        <td style="padding: 8px 0; font-weight: bold;">Metal Type</td>
        <td style="padding: 8px 0;">${sample.metaltype || 'Gold'}</td>
      </tr>
      <tr style="border-bottom: 1px solid #eee;">
        <td style="padding: 8px 0; font-weight: bold;">Available Purity</td>
        <td style="padding: 8px 0;">${[...new Set(variants.map(v => normalizeMetalQuality(v.metalquality)))].join(', ')}</td>
      </tr>
      <tr style="border-bottom: 1px solid #eee;">
        <td style="padding: 8px 0; font-weight: bold;">Available Colors</td>
        <td style="padding: 8px 0;">${[...new Set(variants.map(v => normalizeMetalColor(v.metalcolor)))].join(', ')}</td>
      </tr>`;

  if (sample.grosswt) {
    html += `
      <tr style="border-bottom: 1px solid #eee;">
        <td style="padding: 8px 0; font-weight: bold;">Approx. Gross Weight</td>
        <td style="padding: 8px 0;">${sample.grosswt} g</td>
      </tr>`;
  }

  if (sample.metalwt) {
    html += `
      <tr style="border-bottom: 1px solid #eee;">
        <td style="padding: 8px 0; font-weight: bold;">Approx. Net Metal Weight</td>
        <td style="padding: 8px 0;">${sample.metalwt} g</td>
      </tr>`;
  }

  if (Array.isArray(diamonds) && diamonds.length > 0) {
    const d = diamonds[0];
    html += `
      <tr style="border-bottom: 1px solid #eee;">
        <td style="padding: 8px 0; font-weight: bold;">Diamond Weight</td>
        <td style="padding: 8px 0;">${d.weight_ctw || 0} Carats (${d.pieces || 1} pcs)</td>
      </tr>
      <tr style="border-bottom: 1px solid #eee;">
        <td style="padding: 8px 0; font-weight: bold;">Diamond Shape & Clarity</td>
        <td style="padding: 8px 0;">${d.shape || 'Round'} / ${d.clarity || 'SI'} ${d.color || 'IJ'}</td>
      </tr>`;
  }

  if (Array.isArray(stones) && stones.length > 0) {
    const s = stones[0];
    html += `
      <tr style="border-bottom: 1px solid #eee;">
        <td style="padding: 8px 0; font-weight: bold;">Gemstone</td>
        <td style="padding: 8px 0;">${s.type || s.shape || 'Colorstone'} (${s.weight_ctw || 0} Carats)</td>
      </tr>`;
  }

  html += `
      <tr style="border-bottom: 1px solid #eee;">
        <td style="padding: 8px 0; font-weight: bold;">HSN Code</td>
        <td style="padding: 8px 0;">71131910</td>
      </tr>
    </tbody>
  </table>
</div>`;

  return html;
}

/**
 * Detects normalized metal color from a trailing filename hint (e.g. "Rose", "R", "Yellow_Gold", "White")
 */
export function detectColorFromImageHint(hint) {
  if (!hint) return '';
  const h = String(hint).trim().toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  if (!h) return '';
  if (h === 'R' || h === 'RG' || h.includes('ROSE') || h.includes('PINK')) return 'Rose Gold';
  if (h === 'Y' || h === 'YG' || h.includes('YELLOW')) return 'Yellow Gold';
  if (h === 'W' || h === 'WG' || h.includes('WHITE') || h.includes('PLATINUM') || h.includes('SILVER')) return 'White Gold';
  return '';
}

/**
 * Extracts sequence number (1, 2, 3...) and trailing variant hint from an Optigo or Shopify CDN image URL
 * Examples:
 *   .../CJ6000SLR~1.webp          -> { seq: 1, rawVariantHint: '', normalizedColor: '' }
 *   .../CJ6000SLR~2~Rose.webp     -> { seq: 2, rawVariantHint: 'Rose', normalizedColor: 'Rose Gold' }
 *   .../CJ6000SLR_1_Yellow.webp   -> { seq: 1, rawVariantHint: 'Yellow', normalizedColor: 'Yellow Gold' }
 */
export function parseImageMeta(url) {
  const filename = decodeURIComponent(String(url || '').split('/').pop().split('?')[0]);
  const stem = filename.replace(/\.[a-z0-9]+$/i, '');
  // Strip optional Shopify UUID dedupe suffix like _a1b2c3d4-e5f6-...
  const cleanStem = stem.replace(/_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, '');
  const parts = cleanStem.split(/[~_]+/).filter(Boolean);

  let seq = 9999;
  let seqIndex = -1;
  for (let i = 1; i < parts.length; i++) {
    if (/^\d+$/.test(parts[i])) {
      seq = parseInt(parts[i], 10);
      seqIndex = i;
      break;
    }
  }

  let rawVariantHint = '';
  if (seqIndex !== -1 && seqIndex < parts.length - 1) {
    rawVariantHint = parts.slice(seqIndex + 1).join(' ').trim();
  } else if (parts.length >= 2 && !/^\d+$/.test(parts[parts.length - 1])) {
    rawVariantHint = parts[parts.length - 1].trim();
  }

  const normalizedColor = detectColorFromImageHint(rawVariantHint);

  return {
    url,
    filename,
    seq,
    rawVariantHint,
    normalizedColor,
    hasVariantHint: Boolean(rawVariantHint)
  };
}

/**
 * Sorts image URLs cleanly by sequence number (1, 2, 3...), keeping generic/primary images first
 * and grouping trailing variant-named images cleanly in 1, 2, 3 order per variant.
 */
export function sortOptigoImages(urls = [], primaryColor = '') {
  const metas = urls.map((u, idx) => ({ ...parseImageMeta(u), originalIndex: idx }));
  const normPrimary = primaryColor ? normalizeMetalColor(primaryColor) : '';

  metas.sort((a, b) => {
    const aGroup = !a.hasVariantHint ? 0 : (normPrimary && a.normalizedColor === normPrimary ? 1 : 2);
    const bGroup = !b.hasVariantHint ? 0 : (normPrimary && b.normalizedColor === normPrimary ? 1 : 2);
    if (aGroup !== bGroup) return aGroup - bGroup;

    if (aGroup === 2 && a.rawVariantHint.toLowerCase() !== b.rawVariantHint.toLowerCase()) {
      return a.rawVariantHint.localeCompare(b.rawVariantHint);
    }

    if (a.seq !== b.seq) return a.seq - b.seq;
    return a.originalIndex - b.originalIndex;
  });

  return metas.map(m => m.url);
}

/**
 * Finds the best matching image URL (lowest sequence number, e.g. ~1) for a specific variant
 * based on trailing variant name / metal color in the URL.
 */
export function findBestImageForVariant(urls = [], { color = '', purity = '', size = '', articleno = '' } = {}) {
  if (!urls.length) return null;
  const metas = urls.map(parseImageMeta).sort((a, b) => a.seq - b.seq);
  const normColor = color ? normalizeMetalColor(color) : '';
  const artLower = String(articleno || '').trim().toLowerCase();
  const purityLower = String(purity || '').trim().toLowerCase();
  const sizeLower = String(size || '').trim().toLowerCase();

  // 1. Exact article number match at end of filename
  if (artLower) {
    const byArt = metas.find(m => m.hasVariantHint && m.rawVariantHint.toLowerCase().includes(artLower));
    if (byArt) return byArt.url;
  }

  // 2. Matching normalized metal color + purity/size if both present in hint
  if (normColor) {
    const colorMatches = metas.filter(m => m.normalizedColor === normColor);
    if (colorMatches.length > 0) {
      if (purityLower) {
        const exactPurity = colorMatches.find(m => m.rawVariantHint.toLowerCase().includes(purityLower));
        if (exactPurity) return exactPurity.url;
      }
      return colorMatches[0].url; // Lowest sequence (~1) for that color
    }
  }

  // 3. Matching purity or size token in trailing hint
  if (purityLower) {
    const byPurity = metas.find(m => m.hasVariantHint && m.rawVariantHint.toLowerCase().includes(purityLower));
    if (byPurity) return byPurity.url;
  }
  if (sizeLower) {
    const bySize = metas.find(m => m.hasVariantHint && m.rawVariantHint.toLowerCase() === sizeLower);
    if (bySize) return bySize.url;
  }

  // 4. Fallback to lowest-sequence untagged/generic base image (e.g. ~1.webp for the default/primary color)
  const genericDefault = metas.find(m => !m.hasVariantHint);
  if (genericDefault) return genericDefault.url;

  return null;
}

/**
 * Extracts, cleans, and sorts image URLs from comma-separated string by sequence number (1, 2, 3...)
 */
export function parseImageUrls(imagesrc) {
  if (!imagesrc || typeof imagesrc !== 'string') return [];
  const raw = imagesrc
    .split(',')
    .map(url => url.trim())
    .filter(url => url.startsWith('http://') || url.startsWith('https://'));
  return sortOptigoImages(raw);
}

/**
 * Extracts video URLs
 */
export function parseVideoUrls(videosrc) {
  if (!videosrc || typeof videosrc !== 'string') return [];
  return videosrc
    .split(',')
    .map(url => url.trim())
    .filter(url => url.startsWith('http://') || url.startsWith('https://'));
}

