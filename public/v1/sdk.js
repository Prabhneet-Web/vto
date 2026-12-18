// @ts-check
// Virtual try-on for client websites. Add once per page:
//   <script src="https://vto.example.com/v1/sdk.js" data-client="your-id" async></script>
// Put data-vto-sku="SKU" (and the `hidden` attribute) on any button: the SDK shows it only when that SKU
// has a 3D model, and opens the try-on full-screen when it's tapped. Inside an element with data-vto-only="SKU1 SKU2"
// (a filtered product list), the try-on shows only those.
// Events on window: vto:addtocart {sku, lens} · vto:close · vto:state {state} · vto:ready
// API: window.VTO.open(sku, only?) · window.VTO.close() · window.VTO.setFrame(sku) · window.VTO.setRx(sph) · window.VTO.setPd(mm)
// Back (the browser's, a phone's button or gesture) closes the try-on. VTO.close() returns a promise: a shop that
// navigates right after closing (add to cart → product page) awaits it, so that Back can't undo the navigation.
(() => {
  // Added twice (a theme and an app both include it): one tap opened two try-ons, two cameras and two downloads.
  // Checks for this SDK's own API: a Flutter app's JavaScriptChannel is also called VTO (docs/integration.md).
  if (/** @type {any} */ (window).VTO?.open) return;
  const script = /** @type {HTMLScriptElement} */ (document.currentScript);
  const base = new URL(script.src).origin;
  const page = `${base}/c/${script.dataset.client}/`;
  /** @type {Set<string>} */
  let skus = new Set();
  /** @type {HTMLDialogElement | undefined} */
  let overlay;
  /** @type {Promise<void> | undefined} */ let closing; // a close() whose history entry is still being dropped
  /** @type {Element | null} */
  let opener = null;
  /** @type {HTMLIFrameElement | undefined} */
  let frame;
  let overflow = '';

  /** @type {string[]} */
  let warm = [];
  /** @type {string[]} */
  let warmFrames = []; // glasses' hair and person models: only where a frame's Try on button shows
  /** @type {Set<string>} */
  let frameSkus = new Set();
  /** @type {string[]} */
  let languages = []; // the client's start screen's languages; the first is its address, the others /c/<id>/<lang>/
  const update = () => {
    document.querySelectorAll('[data-vto-sku]').forEach((el) => {
      if (el instanceof HTMLElement) el.hidden = !skus.has(el.dataset.vtoSku ?? '');
    });
    headStart();
  };

  // A head start: once a Try on button is on screen and the page has had 3 s to itself, fetch the try-on's big files
  // (~7 MB, catalog.json `warm`; kept a year, so once per device), and tapping Try on doesn't wait for them. Only
  // where the browser shares one cache with the try-on: the same site (shop.com and tryon.shop.com); another site's
  // copy is never used. Never when the phone is saving data or on a slow connection, nor where the browser doesn't say
  // (Safari, Firefox): Safari's cache never kept the 14.6 MB runtime, so iPhones fetched it again on every page (QA,
  // 11 Dec 2026).
  // ponytail: "same site" by host name: a shop on a subdomain other than www gets no head start.
  let started = false;
  let looking = 0;
  function headStart() {
    if (started || looking || !warm.length) return;
    const at = location.hostname.replace(/^www\./, ''), host = new URL(base).hostname;
    const net = /** @type {any} */ (navigator).connection;
    if (!net || net.saveData || /2g|3g/.test(net.effectiveType ?? '') || (host !== at && !host.endsWith(`.${at}`))) {
      started = true; // not on this page: stop looking (each look costs the page a layout)
      return;
    }
    // At most one look every half second, however often a single-page shop changes the page.
    looking = window.setTimeout(() => {
      looking = 0;
      // On screen: getClientRects covers position:fixed buttons (offsetParent is null for those), not display:none.
      const shown = [...document.querySelectorAll('[data-vto-sku]')].filter((el) => el instanceof HTMLElement && !el.hidden && el.getClientRects().length);
      if (!shown.length) return;
      started = true;
      const files = shown.some((el) => frameSkus.has(/** @type {HTMLElement} */ (el).dataset.vtoSku ?? '')) ? [...warm, ...warmFrames] : warm;
      // Read to the end (CORS: _headers): an unread body can stop part-way and leave half a file in the cache.
      const get = (/** @type {string} */ f) => fetch(base + f, /** @type {RequestInit} */ ({ priority: 'low' })).then((r) => r.arrayBuffer());
      setTimeout(() => files.forEach((f) => get(f).catch(() => {})), 3000);
    }, 500);
  }

  fetch(`${page}catalog.json`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`no client "${script.dataset.client}" at ${base} (${r.status})`))))
    .then((/** @type {{origins: string[], frames: {sku: string}[], contacts?: {sku: string}[], lashes?: {sku: string}[], warm?: string[], warmFrames?: string[], languages?: string[]}} */ c) => {
      // A site the client hasn't listed can't show the try-on (its page refuses to be framed there): no buttons,
      // rather than a blank overlay. Tells the developer why.
      if (location.origin !== base && !c.origins.includes(location.origin)) throw new Error(`${location.origin} is not on this client's list of sites`);
      skus = new Set([...c.frames, ...(c.contacts ?? []), ...(c.lashes ?? [])].map((p) => p.sku));
      warm = c.warm ?? [];
      warmFrames = c.warmFrames ?? [];
      frameSkus = new Set(c.frames.map((f) => f.sku));
      languages = c.languages ?? [];
      update();
      new MutationObserver(update).observe(document.body, { childList: true, subtree: true }); // single-page shops
    })
    .catch((e) => console.warn(`Virtual try-on unavailable: ${e.message}. Try-on buttons stay hidden.`));

  document.addEventListener('click', (e) => {
    const el = e.target instanceof Element ? e.target.closest('[data-vto-sku]') : null;
    if (el instanceof HTMLElement && el.dataset.vtoSku) {
      e.preventDefault();
      open(el.dataset.vtoSku, /** @type {HTMLElement | null} */ (el.closest('[data-vto-only]'))?.dataset.vtoOnly);
    }
  });

  /** @param {string} sku @param {string} [only] a filtered list, SKUs split by spaces: the try-on shows just those */
  function open(sku, only) {
    if (closing) return void closing.then(() => open(sku, only)); // VTO.close(); VTO.open(sku) in one go: the entry is still going
    if (overlay) return send('vto:setFrame', { sku });
    opener = document.activeElement;
    // A modal <dialog> sits above everything on the page (top layer: no z-index fights with chat widgets),
    // keeps keyboard focus inside the try-on, and hides the page behind it from screen readers.
    overlay = document.createElement('dialog');
    overlay.setAttribute('aria-label', 'Virtual try-on');
    overlay.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#000';
    overlay.addEventListener('cancel', (e) => {
      e.preventDefault(); // Escape while focus is on the shop page
      close();
      dispatchEvent(new CustomEvent('vto:close', { detail: {} }));
    });
    frame = document.createElement('iframe');
    const lang = document.documentElement.lang.slice(0, 2).toLowerCase(); // the shop page's language
    const list = only?.trim().split(/\s+/).join(',');
    frame.src = `${page}${languages.indexOf(lang) > 0 ? `${lang}/` : ''}?sku=${encodeURIComponent(sku)}${list ? `&only=${encodeURIComponent(list)}` : ''}`;
    frame.allow = 'camera; fullscreen; web-share';
    frame.title = 'Virtual try-on';
    frame.style.cssText = 'display:block;width:100%;height:100%;border:0';
    overlay.append(frame);
    document.body.append(overlay);
    if (overlay.showModal) overlay.showModal();
    else {
      // iOS < 15.4 has no <dialog>: a plain overlay with the same meaning
      overlay.style.zIndex = '2147483647';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
    }
    overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    // One history entry for the try-on (same address, the page's own state kept for its router): Back pops it and
    // closes the try-on, instead of leaving the page, or changing the page under a try-on that stays open.
    history.pushState({ ...history.state, vto: true }, '');
    frame.focus();
  }

  /** @returns {Promise<void>} once the try-on's history entry is gone */
  function close() {
    const wasOpen = !!overlay;
    overlay?.close?.();
    overlay?.remove();
    overlay = frame = undefined;
    ready = false;
    queue = [];
    document.documentElement.style.overflow = overflow;
    if (opener instanceof HTMLElement) opener.focus(); // back to the "Try on" button
    if (!wasOpen || !history.state?.vto) return Promise.resolve(); // closed by Back: its entry is already gone
    return (closing = new Promise((resolve) => {
      addEventListener('popstate', () => ((closing = undefined), resolve()), { once: true });
      history.back(); // closed any other way: drop its entry, so the next Back leaves the page as expected
    }));
  }

  addEventListener('popstate', () => {
    if (!overlay || history.state?.vto) return;
    close();
    dispatchEvent(new CustomEvent('vto:close', { detail: {} }));
  });

  // Messages sent before the try-on has loaded (VTO.open(sku); VTO.setRx(-2.5) in one go) wait for its 'vto:ready':
  // they used to be dropped.
  let ready = false;
  /** @type {object[]} */ let queue = [];
  /** @param {string} type @param {Record<string, unknown>} [data] */
  function send(type, data = {}) {
    if (closing) return void closing.then(() => send(type, data)); // after the open() waiting on the same close
    const message = { v: 1, type, ...data };
    if (ready) frame?.contentWindow?.postMessage(message, base);
    else if (frame) queue.push(message);
  }

  addEventListener('message', (e) => {
    if (e.origin !== base || !frame || e.source !== frame.contentWindow || e.data?.v !== 1) return;
    const { type, v, ...detail } = e.data;
    if (type === 'vto:close') close();
    if (type === 'vto:ready') {
      ready = true;
      for (const m of queue.splice(0)) frame.contentWindow?.postMessage(m, base);
    }
    dispatchEvent(new CustomEvent(String(type).toLowerCase(), { detail }));
  });

  /** @type {any} */ (window).VTO = {
    open,
    close,
    setFrame: (/** @type {string} */ sku) => send('vto:setFrame', { sku }),
    setRx: (/** @type {number} */ sph) => send('vto:setRx', { sph }), // the shopper's prescription, dioptres
    setPd: (/** @type {number} */ mm) => send('vto:setPd', { mm }), // the shopper's PD from their prescription, mm
  };
})();
