/* ==========================================================================
   CraftArena Luxury Theme — Interactive Engine
   ========================================================================== */

(function () {
  'use strict';

  const body = document.body;
  const backdrop = document.getElementById('caBackdrop');
  const moneyFormat = body.dataset.moneyFormat || 'Rs. {{amount}}';
  const freeShippingThreshold = parseFloat(body.dataset.freeShippingThreshold || '5000');
  const freeShippingReachedMsg = body.dataset.freeShippingReached || "You've earned complimentary insured shipping!";

  function formatMoney(cents) {
    const amount = (Number(cents || 0) / 100).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    return moneyFormat
      .replace(/\{\{\s*amount_no_decimals\s*\}\}/g, amount.split('.')[0])
      .replace(/\{\{\s*amount_with_comma_separator\s*\}\}/g, amount)
      .replace(/\{\{\s*amount\s*\}\}/g, amount);
  }

  /* ------------------------------------------------------------------------
     1. Header Scroll-Up Reveal & Transparent State + Glitch-Free Mega Menu
     ------------------------------------------------------------------------ */
  const headerWrap = document.querySelector('[data-ca-header]');
  let lastScrollY = window.scrollY;

  if (headerWrap) {
    window.addEventListener('scroll', () => {
      const y = window.scrollY;
      if (y > 40) {
        headerWrap.classList.add('is-scrolled');
      } else {
        headerWrap.classList.remove('is-scrolled');
      }

      if (y > 180 && y > lastScrollY && !headerWrap.classList.contains('is-mega-open')) {
        headerWrap.classList.add('is-hidden');
      } else {
        headerWrap.classList.remove('is-hidden');
      }
      lastScrollY = y;
    }, { passive: true });
  }

  const megaTriggers = document.querySelectorAll('[data-mega-trigger]');
  const megaMenu = document.querySelector('[data-mega-menu]');
  const otherNavItems = document.querySelectorAll('.ca-nav-item:not([data-mega-trigger])');
  let megaCloseTimer = null;

  function openMega() {
    if (!megaMenu) return;
    clearTimeout(megaCloseTimer);
    headerWrap?.classList.remove('is-hidden');
    megaMenu.classList.add('is-open');
    headerWrap?.classList.add('is-mega-open');
    backdrop?.classList.add('is-open');
  }

  function closeMegaNow() {
    if (!megaMenu) return;
    clearTimeout(megaCloseTimer);
    megaMenu.classList.remove('is-open');
    headerWrap?.classList.remove('is-mega-open');
    if (!document.querySelector('.ca-drawer.is-open, .ca-modal.is-open, .ca-mobile-menu.is-open, .ca-filter-drawer.is-open')) {
      backdrop?.classList.remove('is-open');
    }
  }

  function scheduleCloseMega() {
    if (!megaMenu) return;
    clearTimeout(megaCloseTimer);
    megaCloseTimer = setTimeout(closeMegaNow, 150);
  }

  megaTriggers.forEach(t => {
    t.addEventListener('mouseenter', openMega);
    t.addEventListener('mouseleave', scheduleCloseMega);
  });
  otherNavItems.forEach(item => {
    item.addEventListener('mouseenter', closeMegaNow);
  });
  if (megaMenu) {
    megaMenu.addEventListener('mouseenter', () => clearTimeout(megaCloseTimer));
    megaMenu.addEventListener('mouseleave', scheduleCloseMega);
  }

  /* ------------------------------------------------------------------------
     2-6. Dynamic Sections & Unified Scroll Motion Engine (Customizer-Safe)
     ------------------------------------------------------------------------ */
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scrubInstances = [];

  const revealObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        revealObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });

  /* Exact Elvara Footer Sticky Curtain Reveal Guard (matches footer.js) */
  function updateFooterScrollEffect() {
    const curtain = document.querySelector('[data-footer-scroll-effect]');
    if (!curtain) {
      body.classList.remove('ca-footer-scroll-effect');
      return;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const hasRequiredHeight = document.body.offsetHeight >= vh * 1.5;
    const curtainHeight = curtain.offsetHeight;
    const headerHeight = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-height')) || 79;

    if (vw < 1025 || !hasRequiredHeight || curtainHeight + headerHeight > vh) {
      body.classList.remove('ca-footer-scroll-effect');
    } else {
      body.classList.add('ca-footer-scroll-effect');
    }
  }

  let footerResizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(footerResizeTimer);
    footerResizeTimer = setTimeout(updateFooterScrollEffect, 150);
  }, { passive: true });
  window.addEventListener('load', updateFooterScrollEffect);

  function initDynamicSections(root = document) {
    // Announcement Bar Carousel
    root.querySelectorAll('[data-announcement]').forEach(bar => {
      if (bar.dataset.caInit) return;
      bar.dataset.caInit = '1';
      const slides = bar.querySelectorAll('.ca-announcement__slide');
      if (slides.length <= 1) return;
      let idx = 0;
      const show = i => {
        idx = (i + slides.length) % slides.length;
        slides.forEach((s, n) => s.classList.toggle('is-active', n === idx));
      };
      bar.querySelector('[data-ann-prev]')?.addEventListener('click', () => show(idx - 1));
      bar.querySelector('[data-ann-next]')?.addEventListener('click', () => show(idx + 1));
      setInterval(() => show(idx + 1), 5000);
    });

    // Full-Screen Hero Slideshow with Progress Bars
    root.querySelectorAll('[data-hero-slider]').forEach(hero => {
      if (hero.dataset.caInit) return;
      hero.dataset.caInit = '1';
      const slides = hero.querySelectorAll('.ca-hero__slide');
      const bars = hero.querySelectorAll('.ca-hero__bar');
      if (slides.length <= 1) return;
      const duration = parseInt(hero.dataset.duration || '6000', 10);
      hero.style.setProperty('--hero-duration', `${duration}ms`);
      let idx = 0;
      let timer = null;

      function go(nextIdx) {
        idx = (nextIdx + slides.length) % slides.length;
        slides.forEach((s, i) => s.classList.toggle('is-active', i === idx));
        bars.forEach((b, i) => {
          b.classList.remove('is-active');
          void b.offsetWidth;
          if (i === idx) b.classList.add('is-active');
        });
        clearTimeout(timer);
        timer = setTimeout(() => go(idx + 1), duration);
      }

      bars.forEach((b, i) => b.addEventListener('click', () => go(i)));
      go(0);
    });

    // Scroll Reveal Observers
    root.querySelectorAll('.ca-reveal').forEach(el => {
      if (el.dataset.caRevealInit) return;
      el.dataset.caRevealInit = '1';
      revealObserver.observe(el);
    });

    // Preload fixed-viewport background photos 600px before entering (Exact Elvara behavior)
    root.querySelectorAll('[data-fixed-bg]').forEach(img => {
      if (img.dataset.caInit) return;
      img.dataset.caInit = '1';
      const io = new IntersectionObserver(entries => {
        if (entries[0]?.isIntersecting) {
          img.loading = 'eager';
          io.disconnect();
        }
      }, { rootMargin: '600px 0px' });
      io.observe(img);
    });

    // Footer Sticky Curtain Reveal check
    updateFooterScrollEffect();

    // Scroll-Scrubbed Brand Statement
    root.querySelectorAll('[data-scrub-statement]').forEach(container => {
      if (container.dataset.caInit) return;
      container.dataset.caInit = '1';
      const textEl = container.querySelector('.ca-statement__text');
      if (!textEl) return;
      const nodes = Array.from(textEl.childNodes);
      const items = [];
      textEl.innerHTML = '';

      nodes.forEach(node => {
        if (node.nodeType === Node.TEXT_NODE) {
          for (const ch of node.textContent) {
            const span = document.createElement('span');
            span.className = 'ca-statement__char';
            span.textContent = ch;
            textEl.appendChild(span);
            items.push(span);
          }
        } else {
          textEl.appendChild(node);
          items.push(node);
        }
      });

      scrubInstances.push({ container, items });
    });

    // Horizontal Carousels + Progress Bars
    root.querySelectorAll('[data-carousel-wrap]').forEach(wrap => {
      if (wrap.dataset.caInit) return;
      wrap.dataset.caInit = '1';
      const track = wrap.querySelector('[data-carousel-track]');
      const prev = wrap.querySelector('[data-carousel-prev]');
      const next = wrap.querySelector('[data-carousel-next]');
      const bar = wrap.querySelector('[data-carousel-progress]');
      if (!track) return;

      const scrollStep = () => Math.max(280, track.clientWidth * 0.75);
      prev?.addEventListener('click', () => track.scrollBy({ left: -scrollStep(), behavior: 'smooth' }));
      next?.addEventListener('click', () => track.scrollBy({ left: scrollStep(), behavior: 'smooth' }));

      function syncProgress() {
        if (!bar) return;
        const maxScroll = track.scrollWidth - track.clientWidth;
        if (maxScroll <= 0) {
          bar.style.width = '100%';
          bar.style.left = '0%';
          return;
        }
        const ratio = track.scrollLeft / maxScroll;
        bar.style.width = '30%';
        bar.style.left = `${ratio * 70}%`;
      }
      track.addEventListener('scroll', syncProgress, { passive: true });
      syncProgress();
    });

    // Product Tabs
    root.querySelectorAll('[data-tabs-section]').forEach(section => {
      if (section.dataset.caInit) return;
      section.dataset.caInit = '1';
      const buttons = section.querySelectorAll('[data-tab-btn]');
      const panels = section.querySelectorAll('[data-tab-panel]');
      buttons.forEach(btn => {
        btn.addEventListener('click', () => {
          const target = btn.dataset.tabBtn;
          buttons.forEach(b => b.classList.toggle('is-active', b === btn));
          panels.forEach(p => p.classList.toggle('is-active', p.dataset.tabPanel === target));
        });
      });
    });

    // Dark Crown Jewels 3D Center-Spotlight Carousel
    root.querySelectorAll('[data-crown-showcase]').forEach(sec => {
      if (sec.dataset.caInit) return;
      sec.dataset.caInit = '1';
      const items = Array.from(sec.querySelectorAll('[data-crown-item]'));
      const metas = Array.from(sec.querySelectorAll('[data-crown-meta]'));
      const len = items.length;
      if (!len) return;
      let idx = Math.floor(len / 2);

      function activate(i) {
        idx = ((i % len) + len) % len;
        items.forEach((el, n) => {
          let offset = n - idx;
          if (offset > len / 2) offset -= len;
          if (offset < -len / 2) offset += len;
          el.style.setProperty('--slot', String(offset));
          el.classList.toggle('is-active', n === idx);
        });
        metas.forEach((el, n) => el.classList.toggle('is-active', n === idx));
      }
      items.forEach((el, i) => el.addEventListener('click', () => activate(i)));
      sec.querySelector('[data-crown-prev]')?.addEventListener('click', () => activate(idx - 1));
      sec.querySelector('[data-crown-next]')?.addEventListener('click', () => activate(idx + 1));
      activate(idx);
    });

    // Press Quotes Carousel
    root.querySelectorAll('[data-press-section]').forEach(sec => {
      if (sec.dataset.caInit) return;
      sec.dataset.caInit = '1';
      const quotes = sec.querySelectorAll('.ca-press__quote');
      const logos = sec.querySelectorAll('.ca-press__logo');
      logos.forEach((logo, i) => {
        logo.addEventListener('click', () => {
          logos.forEach((l, n) => l.classList.toggle('is-active', n === i));
          quotes.forEach((q, n) => q.classList.toggle('is-active', n === i));
        });
      });
    });

    // Before/After Comparison Slider
    root.querySelectorAll('[data-compare-slider]').forEach(slider => {
      if (slider.dataset.caInit) return;
      slider.dataset.caInit = '1';
      const range = slider.querySelector('.ca-compare-slider__range');
      if (!range) return;
      const update = () => slider.style.setProperty('--pos', `${range.value}%`);
      range.addEventListener('input', update);
      update();
    });

    // Shop the Look Hotspots
    root.querySelectorAll('[data-shop-look]').forEach(sec => {
      if (sec.dataset.caInit) return;
      sec.dataset.caInit = '1';
      const dots = sec.querySelectorAll('[data-hotspot]');
      const slides = sec.querySelectorAll('[data-look-slide]');
      function select(i) {
        dots.forEach((d, n) => d.classList.toggle('is-active', n === i));
        slides.forEach((s, n) => s.classList.toggle('is-active', n === i));
      }
      dots.forEach((d, i) => d.addEventListener('click', () => select(i)));
      select(0);
    });

    // Collections Hover Background Crossfade
    root.querySelectorAll('[data-hover-cols]').forEach(sec => {
      if (sec.dataset.caInit) return;
      sec.dataset.caInit = '1';
      const links = sec.querySelectorAll('[data-hover-col-link]');
      const bgs = sec.querySelectorAll('[data-hover-col-bg]');
      links.forEach((link, i) => {
        link.addEventListener('mouseenter', () => {
          links.forEach((l, n) => l.classList.toggle('is-active', n === i));
          bgs.forEach((b, n) => b.classList.toggle('is-active', n === i));
        });
      });
    });

    // FAQ Single-Open Accordion Per Category (Exact Elvara Behavior)
    root.querySelectorAll('[data-faq-group]').forEach(group => {
      if (group.dataset.caInit) return;
      group.dataset.caInit = '1';
      const items = group.querySelectorAll('.ca-faq-item');
      items.forEach(item => {
        item.addEventListener('toggle', () => {
          if (!item.open) return;
          items.forEach(other => {
            if (other !== item && other.open) other.open = false;
          });
        });
      });
    });
  }

  // Smooth rAF Scroll Motion Engine (Hero Parallax, Scrub Statement, Sticky Band BG, 3-Col Parallax Gallery)
  let scrollRafId = null;
  function runScrollMotion() {
    scrollRafId = null;
    const vh = window.innerHeight || 800;
    const vw = window.innerWidth || 1280;

    // 1. Scroll-Scrubbed Brand Statement
    scrubInstances.forEach(({ container, items }) => {
      if (!container.isConnected) return;
      const rect = container.getBoundingClientRect();
      const progress = Math.min(1, Math.max(0, (vh * 0.85 - rect.top) / (vh * 0.65)));
      const litCount = Math.floor(progress * items.length);
      items.forEach((item, i) => item.classList.toggle('is-lit', i <= litCount));
    });

    if (prefersReducedMotion) return;

    // 2. Hero Scroll Parallax
    const hero = document.querySelector('[data-hero-slider]');
    if (hero) {
      const rect = hero.getBoundingClientRect();
      if (rect.bottom > 0 && rect.top < vh) {
        const shift = Math.max(-90, Math.min(90, -rect.top * 0.24));
        hero.style.setProperty('--hero-parallax', `${shift.toFixed(1)}px`);
      }
    }

    // 3. Staggered 3-Column Parallax Gallery
    document.querySelectorAll('[data-parallax-gallery]').forEach(gallery => {
      const cols = gallery.querySelectorAll('[data-parallax-col]');
      if (vw < 768) {
        cols.forEach(col => { col.style.transform = ''; });
        return;
      }
      const rect = gallery.getBoundingClientRect();
      if (rect.bottom < -200 || rect.top > vh + 200) return;
      const centerOffset = (rect.top + rect.height * 0.5 - vh * 0.5) / vh;
      cols.forEach(col => {
        const speed = parseFloat(col.dataset.parallaxCol || '0.3');
        const shift = Math.max(-140, Math.min(140, centerOffset * speed * 140));
        col.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0)`;
      });
    });
  }

  function scheduleScrollMotion() {
    if (!scrollRafId) scrollRafId = requestAnimationFrame(runScrollMotion);
  }

  initDynamicSections(document);
  runScrollMotion();
  window.addEventListener('scroll', scheduleScrollMotion, { passive: true });
  window.addEventListener('resize', scheduleScrollMotion, { passive: true });
  document.addEventListener('shopify:section:load', e => {
    initDynamicSections(e.target);
    scheduleScrollMotion();
  });

  /* ------------------------------------------------------------------------
     7. Product Card Swatch Image Swap
     ------------------------------------------------------------------------ */
  document.addEventListener('click', e => {
    const swatch = e.target.closest('[data-card-swatch]');
    if (!swatch) return;
    const card = swatch.closest('.ca-card');
    if (!card) return;
    card.querySelectorAll('[data-card-swatch]').forEach(s => s.classList.remove('is-active'));
    swatch.classList.add('is-active');
    const newImg = swatch.dataset.variantImg;
    const primaryImg = card.querySelector('.ca-card__img--primary');
    if (newImg && primaryImg) primaryImg.src = newImg;
    const variantId = swatch.dataset.variantId;
    const quickAddBtn = card.querySelector('[data-quick-add]');
    if (variantId && quickAddBtn) quickAddBtn.dataset.quickAdd = variantId;
  });

  /* ------------------------------------------------------------------------
     8. Unified Overlay / Drawer / Modal Controller
     ------------------------------------------------------------------------ */
  function closeAllOverlays() {
    closeMegaNow();
    document.querySelectorAll('.ca-drawer.is-open, .ca-modal.is-open, .ca-mobile-menu.is-open, .ca-filter-drawer.is-open, .ca-lightbox.is-open')
      .forEach(el => el.classList.remove('is-open'));
    document.querySelectorAll('[data-open-filters]').forEach(b => b.setAttribute('aria-expanded', 'false'));
    backdrop?.classList.remove('is-open');
    body.style.overflow = '';
  }

  function openOverlay(el) {
    if (!el) return;
    if (el.parentElement !== body) body.appendChild(el);
    closeAllOverlays();
    el.classList.add('is-open');
    backdrop?.classList.add('is-open');
    body.style.overflow = 'hidden';
  }

  // Portal section-scoped overlays directly to <body> so they always paint above #caBackdrop (z-index: 90)
  ['caFilterDrawer', 'caMobileMenu', 'caLightbox'].forEach(id => {
    const el = document.getElementById(id);
    if (el && el.parentElement !== body) body.appendChild(el);
  });

  backdrop?.addEventListener('click', closeAllOverlays);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAllOverlays(); });
  document.addEventListener('click', e => {
    if (e.target.closest('[data-close-overlay]')) closeAllOverlays();
  });

  document.querySelectorAll('[data-open-mobile-menu]').forEach(btn => {
    btn.addEventListener('click', () => openOverlay(document.getElementById('caMobileMenu')));
  });
  document.querySelectorAll('[data-open-search]').forEach(btn => {
    btn.addEventListener('click', () => {
      const drawer = document.getElementById('caSearchDrawer');
      openOverlay(drawer);
      setTimeout(() => drawer?.querySelector('input')?.focus(), 200);
    });
  });
  document.querySelectorAll('[data-open-cart]').forEach(btn => {
    btn.addEventListener('click', e => {
      const drawer = document.getElementById('caCartDrawer');
      if (!drawer) return;
      e.preventDefault();
      refreshCart().then(() => openOverlay(drawer));
    });
  });
  document.querySelectorAll('[data-open-filters]').forEach(btn => {
    btn.addEventListener('click', () => {
      const drawer = document.getElementById('caFilterDrawer');
      if (!drawer) return;
      openOverlay(drawer);
      btn.setAttribute('aria-expanded', 'true');
    });
  });

  /* Collection Filter Drawer: Dual-Thumb Price Range Slider + Live Count Preview + Toolbar Sort Sync */
  const filterForm = document.querySelector('[data-filter-form]');
  const filterSubmitBtn = document.querySelector('[data-filter-submit]');
  const toolbarSort = document.querySelector('[data-toolbar-sort]');
  const drawerSort = document.querySelector('[data-drawer-sort]');

  if (toolbarSort) {
    toolbarSort.addEventListener('change', () => {
      const url = new URL(window.location.href);
      url.searchParams.set('sort_by', toolbarSort.value);
      window.location.href = url.toString();
    });
  }

  let filterPreviewTimer = null;
  function previewFilterCount() {
    if (!filterForm || !filterSubmitBtn) return;
    clearTimeout(filterPreviewTimer);
    filterPreviewTimer = setTimeout(async () => {
      try {
        const params = new URLSearchParams(new FormData(filterForm));
        // Avoid sending 0 / max default price if untouched so URL stays clean
        const pr = filterForm.querySelector('[data-price-range]');
        if (pr) {
          const maxLimit = parseInt(pr.dataset.max || '0', 10);
          const minIn = pr.querySelector('[data-price-min-input]');
          const maxIn = pr.querySelector('[data-price-max-input]');
          if (minIn && parseInt(minIn.value || '0', 10) <= 0) params.delete(minIn.name);
          if (maxIn && parseInt(maxIn.value || '0', 10) >= maxLimit) params.delete(maxIn.name);
        }
        const url = `${filterForm.getAttribute('action') || window.location.pathname}?${params.toString()}`;
        const res = await fetch(url, { headers: { 'X-Requested-With': 'XMLHttpRequest' } });
        if (!res.ok) return;
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const nextBtn = doc.querySelector('[data-filter-submit]');
        if (nextBtn) filterSubmitBtn.textContent = nextBtn.textContent.trim();
      } catch {
        // Silent fallback on network interruption
      }
    }, 220);
  }

  if (filterForm) {
    filterForm.addEventListener('change', previewFilterCount);
    filterForm.addEventListener('submit', e => {
      const pr = filterForm.querySelector('[data-price-range]');
      if (!pr) return;
      const maxLimit = parseInt(pr.dataset.max || '0', 10);
      const minIn = pr.querySelector('[data-price-min-input]');
      const maxIn = pr.querySelector('[data-price-max-input]');
      if (minIn && parseInt(minIn.value || '0', 10) <= 0) minIn.disabled = true;
      if (maxIn && parseInt(maxIn.value || '0', 10) >= maxLimit) maxIn.disabled = true;
    });
    if (drawerSort && toolbarSort) {
      drawerSort.addEventListener('change', () => { toolbarSort.value = drawerSort.value; });
    }
  }

  document.querySelectorAll('[data-price-range]').forEach(wrap => {
    const maxLimit = Math.max(1, parseInt(wrap.dataset.max || '100000', 10));
    const minRange = wrap.querySelector('[data-range-min]');
    const maxRange = wrap.querySelector('[data-range-max]');
    const minInput = wrap.querySelector('[data-price-min-input]');
    const maxInput = wrap.querySelector('[data-price-max-input]');
    const fill = wrap.querySelector('[data-range-fill]');
    if (!minRange || !maxRange || !minInput || !maxInput || !fill) return;

    function syncVisual(minVal, maxVal) {
      const lo = Math.max(0, Math.min(minVal, maxVal));
      const hi = Math.min(maxLimit, Math.max(minVal, maxVal));
      minRange.value = lo;
      maxRange.value = hi;
      minInput.value = lo;
      maxInput.value = hi;
      const leftPct = (lo / maxLimit) * 100;
      const rightPct = 100 - (hi / maxLimit) * 100;
      fill.style.left = `${leftPct}%`;
      fill.style.right = `${rightPct}%`;
    }

    minRange.addEventListener('input', () => {
      const v = Math.min(parseInt(minRange.value, 10), parseInt(maxRange.value, 10));
      syncVisual(v, parseInt(maxRange.value, 10));
      previewFilterCount();
    });
    maxRange.addEventListener('input', () => {
      const v = Math.max(parseInt(maxRange.value, 10), parseInt(minRange.value, 10));
      syncVisual(parseInt(minRange.value, 10), v);
      previewFilterCount();
    });
    minInput.addEventListener('input', () => {
      const v = Math.max(0, Math.min(parseInt(minInput.value || '0', 10), parseInt(maxInput.value || maxLimit, 10)));
      syncVisual(v, parseInt(maxInput.value || maxLimit, 10));
      previewFilterCount();
    });
    maxInput.addEventListener('input', () => {
      const v = Math.min(maxLimit, Math.max(parseInt(maxInput.value || maxLimit, 10), parseInt(minInput.value || '0', 10)));
      syncVisual(parseInt(minInput.value || '0', 10), v);
      previewFilterCount();
    });

    syncVisual(parseInt(minRange.value || '0', 10), parseInt(maxRange.value || maxLimit, 10));
  });

  /* ------------------------------------------------------------------------
     9. Live Shopify Ajax Cart Drawer + Free Shipping Progress
     ------------------------------------------------------------------------ */
  const cartDrawer = document.getElementById('caCartDrawer');

  async function refreshCart() {
    try {
      const res = await fetch('/cart.js', { headers: { Accept: 'application/json' } });
      const cart = await res.json();
      renderCart(cart);
      return cart;
    } catch (err) {
      console.error('Cart fetch error:', err);
    }
  }

  function renderCart(cart) {
    document.querySelectorAll('[data-cart-count]').forEach(el => {
      el.textContent = cart.item_count || 0;
    });

    if (!cartDrawer) return;
    const bodyEl = cartDrawer.querySelector('[data-cart-body]');
    const footEl = cartDrawer.querySelector('[data-cart-foot]');
    const totalEl = cartDrawer.querySelector('[data-cart-total]');
    const shipMsg = cartDrawer.querySelector('[data-shipping-msg]');
    const shipFill = cartDrawer.querySelector('[data-shipping-fill]');

    // Free shipping progress bar
    if (shipMsg && shipFill) {
      const thresholdCents = freeShippingThreshold * 100;
      const pct = Math.min(100, Math.round((cart.total_price / Math.max(1, thresholdCents)) * 100));
      shipFill.style.width = `${pct}%`;
      if (cart.total_price >= thresholdCents) {
        shipMsg.textContent = freeShippingReachedMsg;
      } else {
        const remaining = formatMoney(thresholdCents - cart.total_price);
        shipMsg.textContent = `Add ${remaining} more for complimentary insured shipping`;
      }
    }

    if (totalEl) totalEl.textContent = formatMoney(cart.total_price);

    if (!cart.items || cart.items.length === 0) {
      bodyEl.innerHTML = `
        <div style="text-align:center; padding: 6rem 1.6rem;">
          <h3 class="h3" style="margin-bottom:1rem;">Your cart is empty</h3>
          <p style="opacity:0.7; margin-bottom:2.8rem;">Explore our handcrafted fine jewellery collections.</p>
          <a href="/collections/all" class="ca-btn ca-btn--primary">Continue Shopping</a>
        </div>`;
      if (footEl) footEl.style.display = 'none';
      return;
    }

    if (footEl) footEl.style.display = 'block';
    bodyEl.innerHTML = cart.items.map(item => `
      <div class="ca-cart-item" data-line-key="${item.key}">
        <img class="ca-cart-item__img" src="${item.image || ''}" alt="${item.product_title}">
        <div style="display:flex; flex-direction:column; justify-content:space-between;">
          <div style="display:flex; justify-content:space-between; gap:1rem;">
            <div>
              <a href="${item.url}" style="font-weight:500; font-size:1.4rem;">${item.product_title}</a>
              ${item.variant_title ? `<div style="font-size:1.25rem; opacity:0.65; margin-top:0.2rem;">${item.variant_title}</div>` : ''}
            </div>
            <button type="button" data-cart-remove="${item.key}" aria-label="Remove" style="opacity:0.55;">✕</button>
          </div>
          <div style="display:flex; align-items:center; justify-content:space-between; margin-top:1.2rem;">
            <span style="font-weight:500;">${formatMoney(item.final_line_price)}</span>
            <div class="ca-qty">
              <button type="button" data-cart-qty="${item.key}" data-delta="-1">−</button>
              <span>${item.quantity}</span>
              <button type="button" data-cart-qty="${item.key}" data-delta="1">+</button>
            </div>
          </div>
        </div>
      </div>
    `).join('');
  }

  async function addToCart(variantId, quantity = 1) {
    const res = await fetch('/cart/add.js', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ id: Number(variantId), quantity: Number(quantity) })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(err.description || 'Could not add item to cart.');
      return;
    }
    await refreshCart();
    if (cartDrawer) openOverlay(cartDrawer);
  }

  document.addEventListener('click', async e => {
    const quickAdd = e.target.closest('[data-quick-add]');
    if (quickAdd) {
      e.preventDefault();
      quickAdd.disabled = true;
      await addToCart(quickAdd.dataset.quickAdd, 1);
      quickAdd.disabled = false;
      return;
    }

    const removeBtn = e.target.closest('[data-cart-remove]');
    if (removeBtn) {
      await fetch('/cart/change.js', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: removeBtn.dataset.cartRemove, quantity: 0 })
      });
      await refreshCart();
      return;
    }

    const qtyBtn = e.target.closest('[data-cart-qty]');
    if (qtyBtn) {
      const key = qtyBtn.dataset.cartQty;
      const delta = parseInt(qtyBtn.dataset.delta, 10);
      const countEl = qtyBtn.parentElement.querySelector('span');
      const nextQty = Math.max(0, parseInt(countEl.textContent, 10) + delta);
      await fetch('/cart/change.js', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: key, quantity: nextQty })
      });
      await refreshCart();
    }
  });

  // Intercept main PDP add-to-cart forms when cart drawer enabled
  document.addEventListener('submit', async e => {
    const form = e.target.closest('form[data-ajax-cart-form]');
    if (!form || !cartDrawer) return;
    e.preventDefault();
    const variantId = form.querySelector('[name="id"]')?.value;
    const qty = form.querySelector('[name="quantity"]')?.value || 1;
    if (variantId) await addToCart(variantId, qty);
  });

  // Cart note save
  document.querySelector('[data-cart-note]')?.addEventListener('change', e => {
    fetch('/cart/update.js', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: e.target.value })
    });
  });

  refreshCart();

  /* ------------------------------------------------------------------------
     10. Predictive Search Drawer
     ------------------------------------------------------------------------ */
  const searchDrawer = document.getElementById('caSearchDrawer');
  if (searchDrawer) {
    const input = searchDrawer.querySelector('[data-search-input]');
    const resultsBox = searchDrawer.querySelector('[data-search-results]');
    const popularBox = searchDrawer.querySelector('[data-search-popular]');
    const viewAllLink = searchDrawer.querySelector('[data-search-view-all]');
    let debounce = null;

    async function runSearch(q) {
      if (!q.trim()) {
        if (popularBox) popularBox.style.display = 'block';
        if (resultsBox) resultsBox.innerHTML = '';
        if (viewAllLink) viewAllLink.style.display = 'none';
        return;
      }
      if (popularBox) popularBox.style.display = 'none';
      if (viewAllLink) {
        viewAllLink.style.display = 'inline-flex';
        viewAllLink.href = `/search?q=${encodeURIComponent(q)}`;
      }
      try {
        const res = await fetch(`/search/suggest.json?q=${encodeURIComponent(q)}&resources[type]=product,collection&resources[limit]=6`);
        const data = await res.json();
        const products = data?.resources?.results?.products || [];
        if (!products.length) {
          resultsBox.innerHTML = '<p style="opacity:0.65; padding:2rem 0;">No matching jewellery found.</p>';
          return;
        }
        resultsBox.innerHTML = products.map(p => `
          <div class="ca-search-row">
            <img src="${p.image || ''}" alt="${p.title}">
            <div style="flex:1; min-width:0;">
              <a href="${p.url}" style="font-weight:500; display:block;">${p.title}</a>
              <span style="font-size:1.3rem; opacity:0.75;">${p.price}</span>
            </div>
            <a href="${p.url}" class="ca-btn ca-btn--secondary" style="min-height:3.6rem; padding:0 1.2rem;">View</a>
          </div>
        `).join('');
      } catch (err) {
        console.error('Predictive search error:', err);
      }
    }

    input?.addEventListener('input', () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => runSearch(input.value), 250);
    });
    searchDrawer.querySelectorAll('[data-search-chip]').forEach(chip => {
      chip.addEventListener('click', () => {
        input.value = chip.dataset.searchChip;
        runSearch(input.value);
      });
    });
  }

  /* ------------------------------------------------------------------------
     11. Quick View Modal (Loads live /products/<handle>.js)
     ------------------------------------------------------------------------ */
  const qvModal = document.getElementById('caQuickViewModal');
  document.addEventListener('click', async e => {
    const btn = e.target.closest('[data-quick-view]');
    if (!btn || !qvModal) return;
    e.preventDefault();
    const handle = btn.dataset.quickView;
    const content = qvModal.querySelector('[data-qv-content]');
    content.innerHTML = '<div style="padding:6rem; text-align:center;">Loading...</div>';
    openOverlay(qvModal);
    try {
      const res = await fetch(`/products/${handle}.js`);
      const product = await res.json();
      const firstVar = product.variants[0];
      content.innerHTML = `
        <div class="ca-nl-modal__grid">
          <div style="background:var(--color-surface); min-height:42rem;">
            <img src="${product.featured_image || ''}" alt="${product.title}" style="width:100%; height:100%; object-fit:cover;">
          </div>
          <div style="padding:3.6rem; display:flex; flex-direction:column; gap:1.6rem; justify-content:center;">
            <h2 class="h3">${product.title}</h2>
            <div style="font-size:1.8rem; font-weight:500;" data-qv-price>${formatMoney(firstVar.price)}</div>
            <select class="ca-field" data-qv-variant>
              ${product.variants.map(v => `<option value="${v.id}" data-price="${v.price}">${v.title} — ${formatMoney(v.price)}</option>`).join('')}
            </select>
            <button type="button" class="ca-btn ca-btn--primary ca-btn--full" data-qv-add>Add to Cart</button>
            <a href="${product.url}" class="ca-link-underline" style="align-self:center;">View Full Details</a>
          </div>
        </div>`;

      const sel = content.querySelector('[data-qv-variant]');
      sel?.addEventListener('change', () => {
        const opt = sel.options[sel.selectedIndex];
        content.querySelector('[data-qv-price]').textContent = formatMoney(opt.dataset.price);
      });
      content.querySelector('[data-qv-add]')?.addEventListener('click', async () => {
        await addToCart(sel.value, 1);
      });
    } catch {
      content.innerHTML = '<div style="padding:4rem; text-align:center;">Unable to load product details.</div>';
    }
  });

  /* ------------------------------------------------------------------------
     12. Collection Grid View Switcher (3 | 4 | 5 columns)
     ------------------------------------------------------------------------ */
  document.querySelectorAll('[data-view-cols]').forEach(btn => {
    btn.addEventListener('click', () => {
      const cols = btn.dataset.viewCols;
      const grid = document.querySelector('.ca-product-grid');
      if (grid) grid.style.setProperty('--cols', cols);
      document.querySelectorAll('[data-view-cols]').forEach(b => b.classList.toggle('is-active', b === btn));
    });
  });

  /* ------------------------------------------------------------------------
     13. PDP Variant Selection + Sticky ATC + Gallery Lightbox
     ------------------------------------------------------------------------ */
  const pdpRoot = document.querySelector('[data-pdp-root]');
  if (pdpRoot) {
    const variantsJson = pdpRoot.querySelector('[data-variants-json]');
    const variants = variantsJson ? JSON.parse(variantsJson.textContent) : [];
    const breakupsJson = pdpRoot.querySelector('[data-breakups-json]');
    const breakupsMap = breakupsJson ? JSON.parse(breakupsJson.textContent) : {};
    const idInput = pdpRoot.querySelector('input[name="id"]');
    const priceEl = pdpRoot.querySelector('[data-pdp-price]');
    const skuEl = pdpRoot.querySelector('[data-pdp-sku]');
    const atcBtn = pdpRoot.querySelector('[data-pdp-atc]');
    const qtyInput = pdpRoot.querySelector('[data-pdp-qty-input]');
    const qtyDisplay = pdpRoot.querySelector('[data-pdp-qty-val]');
    const stickyBar = document.querySelector('[data-sticky-atc]');
    const stickySelect = stickyBar?.querySelector('[data-sticky-variant]');

    function formatRupees(val) {
      return formatMoney(Math.round((Number(val) || 0) * 100));
    }

    function setBreakupAmount(selector, val, prefix = '') {
      const el = pdpRoot.querySelector(selector);
      if (!el) return;
      const num = Number(val) || 0;
      el.textContent = `${prefix}${formatRupees(num)}`;
      el.classList.toggle('is-zero', num <= 0 && !prefix);
    }

    function syncPriceBreakup(variant) {
      if (!variant) return;
      const raw = breakupsMap[String(variant.id)] || null;
      const variantPriceRs = (Number(variant.price) || 0) / 100;
      const diamondAmt = raw ? Number(raw.diamond_amount || 0) : 0;
      const goldAmt = raw ? Number(raw.gold_amount || 0) : 0;
      const stoneAmt = raw ? Number(raw.colorstone_amount || 0) : 0;
      const miscAmt = raw ? Number(raw.misc_other_amount || 0) : 0;
      const makingAmt = raw ? Number(raw.making_charge || 0) : 0;
      const subtotal = raw && Number(raw.subtotal) > 0 ? Number(raw.subtotal) : variantPriceRs;
      const taxAmt = raw && Number(raw.tax_amount) > 0 ? Number(raw.tax_amount) : Number((subtotal * 0.03).toFixed(2));
      const totalWithTax = raw && Number(raw.total_with_tax) > 0 ? Number(raw.total_with_tax) : Number((subtotal + taxAmt).toFixed(2));

      setBreakupAmount('[data-pb-diamond]', diamondAmt);
      setBreakupAmount('[data-pb-gold]', goldAmt);
      setBreakupAmount('[data-pb-stone]', stoneAmt);
      setBreakupAmount('[data-pb-misc]', miscAmt);
      setBreakupAmount('[data-pb-making]', makingAmt);
      setBreakupAmount('[data-pb-subtotal]', subtotal);
      setBreakupAmount('[data-pb-tax]', taxAmt, '+ ');
      setBreakupAmount('[data-pb-total]', totalWithTax);

      const dSub = pdpRoot.querySelector('[data-pb-diamond-sub]');
      if (dSub) dSub.textContent = raw?.diamond_spec ? `${raw.diamond_spec} Natural` : 'Certified Natural Diamonds';
      const gSub = pdpRoot.querySelector('[data-pb-gold-sub]');
      if (gSub) {
        const parts = [raw?.purity, raw?.color].filter(Boolean).join(' ');
        const wt = raw?.net_wt > 0 ? ` · ${raw.net_wt} g` : '';
        gSub.textContent = parts ? `${parts}${wt}` : 'BIS Hallmarked Gold';
      }

      // Also keep Jewellery Specifications rows synced per variant
      const grossEl = pdpRoot.querySelector('[data-spec-gross]');
      if (grossEl && raw?.gross_wt > 0) grossEl.textContent = `${raw.gross_wt} g`;
      const netEl = pdpRoot.querySelector('[data-spec-net]');
      if (netEl && raw?.net_wt > 0) netEl.textContent = `${raw.net_wt} g`;
      const goldSpecEl = pdpRoot.querySelector('[data-spec-gold]');
      if (goldSpecEl && raw) goldSpecEl.textContent = formatRupees(goldAmt);
      const makingSpecEl = pdpRoot.querySelector('[data-spec-making]');
      if (makingSpecEl && raw) makingSpecEl.textContent = formatRupees(makingAmt);
    }

    pdpRoot.querySelectorAll('[data-pdp-qty-btn]').forEach(b => {
      b.addEventListener('click', () => {
        const next = Math.max(1, parseInt(qtyInput.value || '1', 10) + parseInt(b.dataset.pdpQtyBtn, 10));
        qtyInput.value = next;
        if (qtyDisplay) qtyDisplay.textContent = next;
      });
    });

    function detectColorKey(text) {
      const s = String(text || '').toLowerCase();
      if (s.includes('rose') || s.includes('pink')) return 'rose';
      if (s.includes('yellow')) return 'yellow';
      if (s.includes('white') || s.includes('platinum') || s.includes('silver')) return 'white';
      return '';
    }

    function syncGalleryForVariant(variant) {
      const gallery = pdpRoot.querySelector('[data-pdp-gallery]');
      if (!gallery || !variant) return;
      const items = Array.from(gallery.querySelectorAll('.ca-pdp-gallery__item'));
      if (items.length <= 1) return;

      // Determine selected color from variant options
      let colorKey = '';
      for (const optVal of (variant.options || [])) {
        const k = detectColorKey(optVal);
        if (k) { colorKey = k; break; }
      }

      // Check if gallery actually contains any color-tagged media at all
      const hasColorTaggedMedia = items.some(el => el.dataset.mediaColor && el.dataset.mediaColor !== 'default');
      const featuredMediaId = variant.featured_media?.id ? String(variant.featured_media.id) : '';

      let visibleItems = items;

      if (hasColorTaggedMedia && colorKey) {
        const exactColorItems = items.filter(el => el.dataset.mediaColor === colorKey);
        const defaultItems = items.filter(el => el.dataset.mediaColor === 'default');

        if (exactColorItems.length > 0) {
          visibleItems = exactColorItems;
        } else if (featuredMediaId) {
          const matchedEl = items.find(el => el.dataset.mediaId === featuredMediaId);
          visibleItems = matchedEl
            ? [matchedEl, ...defaultItems.filter(el => el !== matchedEl)]
            : (defaultItems.length > 0 ? defaultItems : items);
        } else if (defaultItems.length > 0) {
          // Primary/default color uses the untagged base images (_1, _2, _3) and hides other colors (_Rose, _White)
          visibleItems = defaultItems;
        }
      } else if (featuredMediaId) {
        const matchedEl = items.find(el => el.dataset.mediaId === featuredMediaId);
        if (matchedEl) {
          visibleItems = [matchedEl, ...items.filter(el => el !== matchedEl)];
        }
      }

      const visibleSet = new Set(visibleItems);
      let firstVisibleAssigned = false;
      items.forEach(el => {
        const isVisible = visibleSet.has(el);
        el.classList.toggle('is-hidden-by-variant', !isVisible);
        if (isVisible && !firstVisibleAssigned) {
          el.classList.add('is-hero-media');
          firstVisibleAssigned = true;
        } else {
          el.classList.remove('is-hero-media');
        }
      });

      // Reset mobile horizontal gallery scroll back to the first visible photo
      gallery.scrollLeft = 0;
    }

    const optionGroups = Array.from(pdpRoot.querySelectorAll('[data-option-group]'));

    function syncOptionPillsToVariant(variant) {
      if (!variant || !Array.isArray(variant.options)) return;
      optionGroups.forEach((grp, idx) => {
        const val = variant.options[idx];
        if (!val) return;
        grp.querySelectorAll('[data-option-val]').forEach(b => {
          b.classList.toggle('is-active', b.dataset.optionVal === val);
        });
        const labelVal = grp.querySelector('[data-option-current]');
        if (labelVal) labelVal.textContent = val;
      });
    }

    function syncSelectedVariant(changedGroupIdx = -1, changedVal = '') {
      const selected = optionGroups.map(grp => grp.querySelector('.is-active')?.dataset.optionVal || '');

      // 1. Exact match across all selected options
      let match = variants.find(v => selected.every((val, idx) => v.options[idx] === val));

      // 2. Smart snap: keep the option the user JUST clicked + their currently selected Color (index 0)
      if (!match && changedGroupIdx >= 0 && changedVal) {
        const currentColor = selected[0];
        if (changedGroupIdx !== 0 && currentColor) {
          match = variants.find(v => v.options[0] === currentColor && v.options[changedGroupIdx] === changedVal);
        }
        // 3. Fallback: match any valid variant containing the option the user just clicked
        if (!match) {
          match = variants.find(v => v.options[changedGroupIdx] === changedVal);
        }
      }

      if (!match) match = variants[0];
      if (!match) return;

      // Always keep the pills & labels in sync with the actual valid matched variant
      syncOptionPillsToVariant(match);

      if (idInput) idInput.value = match.id;
      if (priceEl) priceEl.textContent = match.price > 0 ? formatMoney(match.price) : 'Price on Request';
      if (skuEl) skuEl.textContent = match.sku || '';
      if (atcBtn) atcBtn.textContent = match.price > 0 ? `ADD TO CART — ${formatMoney(match.price)}` : 'PRICE ON REQUEST';
      if (stickySelect) stickySelect.value = String(match.id);
      syncPriceBreakup(match);
      syncGalleryForVariant(match);

      const url = new URL(window.location.href);
      url.searchParams.set('variant', match.id);
      window.history.replaceState({}, '', url);
    }

    // Initialize zero-muting, live breakup, and clubbed gallery on load for the initially selected variant
    const initVar = variants.find(v => String(v.id) === String(idInput?.value)) || variants[0];
    if (initVar) {
      syncOptionPillsToVariant(initVar);
      syncPriceBreakup(initVar);
      syncGalleryForVariant(initVar);
    }

    pdpRoot.querySelectorAll('[data-option-val]').forEach(btn => {
      btn.addEventListener('click', () => {
        const group = btn.closest('[data-option-group]');
        const groupIdx = optionGroups.indexOf(group);
        group.querySelectorAll('[data-option-val]').forEach(b => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        const labelVal = group.querySelector('[data-option-current]');
        if (labelVal) labelVal.textContent = btn.dataset.optionVal;
        syncSelectedVariant(groupIdx, btn.dataset.optionVal);
      });
    });

    // Sticky ATC bar only appears AFTER scrolling past the main Add to Cart button
    if (stickyBar && atcBtn) {
      const syncStickyAtc = () => {
        const rect = atcBtn.getBoundingClientRect();
        stickyBar.classList.toggle('is-visible', rect.bottom < 0);
      };
      window.addEventListener('scroll', syncStickyAtc, { passive: true });
      syncStickyAtc();
      stickyBar.querySelector('[data-sticky-add]')?.addEventListener('click', () => {
        addToCart(stickySelect ? stickySelect.value : idInput.value, 1);
      });
    }

    // Lightbox zoom
    const lightbox = document.getElementById('caLightbox');
    const lbImg = lightbox?.querySelector('img');
    pdpRoot.querySelectorAll('[data-zoom-src]').forEach(item => {
      item.addEventListener('click', () => {
        if (!lightbox || !lbImg) return;
        lbImg.src = item.dataset.zoomSrc;
        lightbox.classList.add('is-open');
      });
    });
    lightbox?.addEventListener('click', () => lightbox.classList.remove('is-open'));
  }

  /* ------------------------------------------------------------------------
     14. Newsletter Welcome Modal & Floating Promo Tab
     ------------------------------------------------------------------------ */
  const nlModal = document.getElementById('caNewsletterModal');
  const promoTab = document.querySelector('[data-open-newsletter]');
  promoTab?.addEventListener('click', () => openOverlay(nlModal));

  if (nlModal && nlModal.dataset.autoShow === 'true' && !sessionStorage.getItem('ca_nl_seen')) {
    setTimeout(() => {
      if (!document.querySelector('.ca-drawer.is-open, .ca-modal.is-open')) {
        openOverlay(nlModal);
        sessionStorage.setItem('ca_nl_seen', '1');
      }
    }, 8000);
  }
})();
