// @ts-check
// Virtual try-on for client websites. Add once per page:
//   <script src="https://vto.example.com/v1/sdk.js" data-client="your-id" async>, and its closing tag (not written here: put into
//   a page as it is, by a speed plugin, this script ended at that word)
// Put data-vto-sku="SKU" (and the `hidden` attribute) on any button: the SDK shows it only when the try-on
// has that SKU (glasses, a coloured lens, lashes, makeup), and opens full-screen when it's tapped. Inside an element with data-vto-only="SKU1 SKU2"
// (a filtered product list), the try-on shows only those.
// A link to any page with this script opens the try-on there: ?tryon=SKU.
// Events on window: vto:addtocart {sku, lens} · vto:close · vto:state {state} · vto:ready · vto:error {message}
// API: window.VTO.open(sku, only?) · window.VTO.close() · window.VTO.setFrame(sku) · window.VTO.setRx(sph) · window.VTO.setPd(mm)
// Back (the browser's, a phone's button or gesture) closes the try-on. VTO.close() returns a promise: a shop that
// navigates right after closing (add to cart → product page) awaits it, so that Back can't undo the navigation.
(() => {
  // Added twice (a theme and an app both include it): one tap opened two try-ons, two cameras and two downloads.
  // Checks for this SDK's own API: a Flutter app's JavaScriptChannel is also called VTO (docs/integration.md).
  if (/** @type {any} */ (window).VTO?.open) return;
  // Its own tag. A shop's speed plugin that puts scripts together, or into the page, runs this as another one, or as none:
  // it is known by its address then, where the plugin has left it (docs/integration.md: leave this script out).
  const script = /** @type {HTMLScriptElement | null} */ ([document.currentScript, document.querySelector('script[data-client][src*="/v1/sdk.js"]')].find((s) => s instanceof HTMLScriptElement && s.src && s.dataset.client));
  if (!script) return console.warn('Virtual try-on unavailable: its script tag, with data-client, is not on the page. Leave it out of what puts scripts together.');
  const base = new URL(script.src).origin;
  const page = `${base}/c/${script.dataset.client}/`;
  /** @type {Set<string> | undefined} */
  let skus; // once the list is in, in small letters: shops write theirs either way, and the try-on doesn't mind
  /** @type {HTMLDialogElement | undefined} */
  let overlay;
  /** @type {Promise<void> | undefined} */ let closing; // a close() whose history entry is still being dropped
  /** @type {Element | null} */
  let opener = null;
  /** @type {HTMLIFrameElement | undefined} */
  let frame;
  let overflow = '';
  /** The shop page's own parts, at rest while the try-on covers them, each with its inline values from before. @type {[HTMLElement, string, string][]} */
  let rested = [];
  /** How far down the page was before its parts were put at rest, and after. */
  let scrolled = [0, 0];

  /** @type {string[]} */
  let warm = [];
  /** @type {string[]} */
  let warmFrames = []; // glasses' hair and person models: only where a frame's Try on button shows
  /** @type {Set<string>} */
  let frameSkus = new Set();
  /** @type {string[] | undefined} */
  let languages; // once the list is in: the try-on's languages for this client; the first is its address, the others /c/<id>/<lang>/
  /** @type {Record<string, string>} */
  let labels = {}; // its name for a screen reader (and the browser's tooltip) in those other than English
  /** @type {Record<string, string>} */
  let closeLabels = {}; // …and its X's
  const small = (/** @type {{sku: string}[]} */ products) => new Set(products.map((p) => p.sku.toLowerCase()));
  const update = () => {
    if (overlay && !overlay.isConnected) clear();
    document.querySelectorAll('[data-vto-sku]').forEach((el) => {
      if (el instanceof HTMLElement) el.hidden = !skus?.has((el.dataset.vtoSku ?? '').toLowerCase());
    });
    headStart();
  };

  // A head start: once a Try on button is on screen, or less than a screen away, and the page has had 3 s to itself, fetch
  // the try-on's big files (~7 MB, catalog.json `warm`; kept a year, so once per device), and tapping Try on doesn't wait
  // for them. Only where the browser shares one cache with the try-on: the same site (shop.com and tryon.shop.com); another
  // site's copy is never used. Never when the phone is saving data or on a slow connection, nor where the browser doesn't say
  // (Safari, Firefox): Safari's cache never kept the 14.6 MB runtime, so iPhones fetched it again on every page (QA,
  // 11 Dec 2026).
  // ponytail: "same site" by host name: a shop on a subdomain other than www gets no head start.
  let started = false;
  let looking = 0;
  /** @type {IntersectionObserver | undefined} */
  let near;
  function headStart() {
    if (started || looking || overlay || !warm.length) return;
    const at = location.hostname.replace(/^www\./, ''), host = new URL(base).hostname;
    const net = /** @type {any} */ (navigator).connection;
    if (!net || net.saveData || /2g|3g/.test(net.effectiveType ?? '') || (host !== at && !host.endsWith(`.${at}`))) {
      started = true; // not on this page: stop looking (each look costs the page a layout)
      return;
    }
    // Watched by the browser, not asked for its place: a button far down the page counted as shown, and a shop's home page,
    // its first one four screens below, fetched 7.8 MB for whoever opened it (review, Dec 2026). (display:none never is near.)
    near = near ?? new IntersectionObserver((seen) => {
      if (started || !seen.some((button) => button.isIntersecting)) return;
      started = true;
      near?.disconnect();
      const shown = [...document.querySelectorAll('[data-vto-sku]')].filter((el) => el instanceof HTMLElement && !el.hidden && el.getClientRects().length);
      const files = shown.some((el) => frameSkus.has((/** @type {HTMLElement} */ (el).dataset.vtoSku ?? '').toLowerCase())) ? [...warm, ...warmFrames] : warm;
      // Read to the end (CORS: _headers): an unread body can stop part-way and leave half a file in the cache.
      const get = (/** @type {string} */ f) => fetch(base + f, /** @type {RequestInit} */ ({ priority: 'low' })).then((r) => r.arrayBuffer());
      // Open by then, the try-on asks itself, for what it needs first (the glasses came 4.6 s later, 4G); closed again, the page
      // looks anew: closed early, it had the least of it (5 s longer at the second tap).
      setTimeout(() => (overlay ? ((near = undefined), (started = false)) : files.forEach((f) => get(f).catch(() => {}))), 3000);
    }, { rootMargin: '100% 0px' });
    // At most one look every half second, however often a single-page shop changes the page.
    looking = window.setTimeout(() => {
      looking = 0;
      document.querySelectorAll('[data-vto-sku]:not([hidden])').forEach((el) => {
        near?.observe(el); // (one watched already stays so, once)
        // One that the shop's own style keeps off the page stands for what is before it: a link of the shop's, which asks by it
        // whether the try-on has the product (PRIMZEE's home page: 5.4 s longer to the glasses, 4G). In the header, or the
        // menu that a phone opens, it is on every page.
        const link = el.previousElementSibling;
        if (link?.matches('a') && !el.getClientRects().length && !el.closest('header, dialog')) near?.observe(link);
      });
    }, 500);
  }

  const list = () =>
    fetch(`${page}catalog.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`no client "${script.dataset.client}" at ${base} (${r.status})`))))
      .then((c) => ((languages = c.languages ?? []), (labels = c.labels ?? {}), (closeLabels = c.closeLabels ?? {}), c));
  // Too old for the try-on (an iPhone before iOS 16.4: no SIMD, as public/old.js): the buttons stay hidden. Opened by the
  // shop's own call all the same, the try-on says so itself.
  const simd = [0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11];
  const old = typeof WebAssembly === 'object' && !WebAssembly.validate(new Uint8Array(simd));
  let listed = old ? undefined : list().catch(() => new Promise((wait) => setTimeout(wait, 3000)).then(list)); // once more: one request lost on the move hid every button until the next page
  (listed ?? Promise.reject(new Error('this browser is too old for it')))
    .then((/** @type {{origins: string[], frames: {sku: string}[], contacts?: {sku: string}[], lashes?: {sku: string}[], makeup?: {sku: string}[], looks?: {sku?: string}[], warm?: string[], warmFrames?: string[]}} */ c) => {
      // A site the client hasn't listed can't show the try-on (its page refuses to be framed there): no buttons,
      // rather than a blank overlay. Tells the developer why. (On the developer's own computer it can: src/bridge.ts)
      if (location.origin !== base && !c.origins.includes(location.origin) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(location.origin)) throw new Error(`${location.origin} is not on this client's list of sites`);
      skus = small([...c.frames, ...(c.contacts ?? []), ...(c.lashes ?? []), ...(c.makeup ?? []), ...(c.looks ?? []).flatMap(({ sku }) => (sku ? [{ sku }] : []))]);
      warm = c.warm ?? [];
      warmFrames = c.warmFrames ?? [];
      frameSkus = small(c.frames);
      update();
      new MutationObserver(update).observe(document.documentElement, { childList: true, subtree: true, attributeFilter: ['data-vto-sku'] }); // single-page shops: buttons added, given another SKU, or a new <body>
      // An ad, a QR code or a friend's message: a page of the shop with ?tryon=SKU opens it at once (its own start screen
      // still asks before the camera). Taken off the address first: Back, a reload or the page sent on doesn't open it again.
      const at = new URL(location.href), sku = at.searchParams.get('tryon');
      if (sku && skus.has(sku.toLowerCase())) {
        at.searchParams.delete('tryon');
        history.replaceState(history.state, '', at);
        // (among those the page shows it with, as from its button there: a product page's cart may know no others. So once the
        // page is read to its end: this script can be there first. Unless the shopper has opened one meanwhile: that is theirs.)
        const go = () => opener || open(sku, [...document.querySelectorAll('[data-vto-only]')].map((el) => el.getAttribute('data-vto-only') ?? '').find((only) => only.toLowerCase().split(/\s+/).includes(sku.toLowerCase())));
        if (document.readyState === 'loading') addEventListener('DOMContentLoaded', go, { once: true });
        else go();
      }
    })
    .catch((e) => console.warn(`Virtual try-on unavailable: ${e.message}. Try-on buttons stay hidden.`));

  document.addEventListener('click', (e) => {
    // What was tapped and all around it, inside a web component too (whose own e.target is only the component).
    const around = e.composedPath().filter((el) => el instanceof HTMLElement);
    const sku = around.find((el) => 'vtoSku' in el.dataset)?.dataset.vtoSku;
    // (not for a SKU the try-on doesn't have, on a button the shop's own styles show all the same: it opened the first product)
    if (sku && (!skus || skus.has(sku.toLowerCase()))) {
      e.preventDefault();
      open(sku, around.find((el) => 'vtoOnly' in el.dataset)?.dataset.vtoOnly);
    }
  });

  /** @param {string} sku @param {string} [only] a filtered list, SKUs split by spaces: the try-on shows just those */
  function open(sku, only) {
    if (closing) return void closing.then(() => open(sku, only)); // VTO.close(); VTO.open(sku) in one go: the entry is still going
    if (overlay && !overlay.isConnected) clear();
    if (overlay) return send('vto:setFrame', { sku });
    opener = document.activeElement;
    const lang = document.documentElement.lang.slice(0, 2).toLowerCase(); // the shop page's language
    // A modal <dialog> sits above everything on the page (top layer: no z-index fights with chat widgets),
    // keeps keyboard focus inside the try-on, and hides the page behind it from screen readers.
    const popup = (overlay = document.createElement('dialog')), tryOn = (frame = document.createElement('iframe'));
    overlay.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#000';
    overlay.setAttribute('aria-label', 'Virtual try-on');
    overlay.addEventListener('cancel', (e) => {
      e.preventDefault(); // Escape while focus is on the shop page
      dismiss();
    });
    frame.allow = 'camera; fullscreen; web-share';
    frame.style.cssText = 'display:block;width:100%;height:100%;border:0';
    frame.referrerPolicy = 'origin'; // Firefox before 148 knows the shop's page by it alone: in one sent with "no-referrer" the try-on had no X and no Add to cart
    const rtl = /^(ar|fa|he|ur)$/;
    const fill = () => {
      const spoken = languages?.includes(lang) ? lang : (languages?.[0] ?? ''); // the try-on's language
      const label = labels[spoken] ?? 'Virtual try-on', shown = only?.trim().split(/\s+/).join(',');
      popup.setAttribute('aria-label', label);
      tryOn.title = label;
      tryOn.src = `${page}${spoken && spoken !== languages?.[0] ? `${spoken}/` : ''}?sku=${encodeURIComponent(sku)}${shown ? `&only=${encodeURIComponent(shown)}` : ''}`;
      cross?.remove();
      cross = makeCross(closeLabels[spoken] ?? 'Close the try-on', spoken in labels && rtl.test(spoken));
      popup.append(tryOn, cross);
    };
    if (languages) fill();
    else popup.append((cross = makeCross('Close the try-on', rtl.test(lang)))); // until the list is in, below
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
    // (Not a second one where an earlier try-on's is left, by a reload with it open or Back and forward again: Back went from
    // the one to the other, and the try-on stayed.)
    if (!history.state?.vto) history.pushState({ ...history.state, vto: true }, '');
    // The page behind is covered, yet its animations and carousels keep working on the one main thread it shares with
    // the try-on's frame (a shop's home page, measured: a quarter of a phone's). content-visibility skips their
    // styling and painting; with its size given, each part keeps its place, so the page keeps its length and scroll.
    // (To a few px: a margin that ran through a part now stays inside it. At the foot of the page that moves the
    // scroll, so close() puts it back; and this comes after the history entry, so that the place Back returns to
    // is the one from before.) Browsers without it (Safari before 18) draw the page behind as before.
    // A dialog or popover the shop opens over the try-on (its cart, on vto:addtocart) wakes the page (wake).
    // ponytail: a part the shop replaces by its clone while the try-on is open keeps the hidden style (close() wakes
    // the parts it put at rest); keep the style in a stylesheet close() removes if a shop is seen to do that
    scrolled = [scrollY, scrollY];
    if (CSS.supports?.('content-visibility', 'hidden')) {
      // The boxes right under <body>. A wrapper with no box of its own (`display: contents`, as some frameworks put
      // there) can't be put at rest: its children are.
      /** @param {Element} el @returns {HTMLElement[]} */
      const parts = (el) =>
        [...el.children].flatMap((part) => {
          const { display } = getComputedStyle(part);
          return part === overlay || !(part instanceof HTMLElement) || display === 'none' ? [] : display === 'contents' ? parts(part) : [part];
        });
      // Measured first, then changed: one layout of the shop's page, not one for each part.
      const sizes = parts(document.body).map((part) => {
        const { width, height } = part.getBoundingClientRect(), box = getComputedStyle(part);
        // the size given is of what is inside its padding and border
        const inside = (/** @type {number} */ size, /** @type {string[]} */ ...sides) =>
          Math.max(0, sides.reduce((left, side) => left - parseFloat(box.getPropertyValue(`padding-${side}`)) - parseFloat(box.getPropertyValue(`border-${side}-width`)), size));
        // (`auto`: a part that has a size remembered by its own `content-visibility: auto` keeps it)
        return /** @type {const} */ ([part, `auto ${inside(width, 'left', 'right')}px auto ${inside(height, 'top', 'bottom')}px`]);
      });
      for (const [part, size] of sizes) {
        rested.push([part, part.style.contentVisibility, part.style.containIntrinsicSize]);
        part.style.containIntrinsicSize = size;
        part.style.contentVisibility = 'hidden';
      }
      scrolled[1] = scrollY;
    }
    frame.focus();
    big = false;
    enlarged();
    // Opened by the shop's own call before the list is in, or in a browser too old, for which nobody asked for it: the list says
    // which languages there are, and an Arabic page got the English try-on. 2 s at most, then as without it.
    if (!languages)
      Promise.race([(listed = listed ?? list()).catch(() => {}), new Promise((late) => setTimeout(late, 2000))]).then(() => {
        if (overlay === popup) fill(), tryOn.focus(); // (not closed meanwhile)
      });
  }

  // An X of this script's own from the first moment: the try-on's comes with its product list, 7 to 30 s after the tap on
  // a slow line, and never when its page can't load; the shopper had no way out but the phone's Back (review, Dec 2026).
  // At the same place, of the same size and look (src/style.css #top, .icon, .glass), and taken away as that one comes
  // (the try-on's first message), so nobody sees two, or one that jumps. `all: revert`: the shop's own button styles stay off it.
  /** @type {HTMLButtonElement | undefined} */
  let cross;
  /** @param {string} name @param {boolean} rtl the try-on is read right to left: its X is on the right */
  function makeCross(name, rtl) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', name);
    b.style.cssText =
      'all:revert;box-sizing:border-box;position:absolute;top:max(12px,env(safe-area-inset-top));width:48px;height:48px;min-height:0;margin:0;padding:12px;' +
      'border:0;border-radius:50%;background:rgb(30 30 32 / 0.62);box-shadow:inset 0 0 0 0.5px rgb(255 255 255 / 0.18);cursor:pointer;' +
      '-webkit-backdrop-filter:blur(20px) saturate(160%);backdrop-filter:blur(20px) saturate(160%);-webkit-tap-highlight-color:transparent';
    b.style[rtl ? 'right' : 'left'] = '12px';
    const [svg, path] = ['svg', 'path'].map((tag) => document.createElementNS('http://www.w3.org/2000/svg', tag));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'display:block;width:24px;height:24px;fill:none;stroke:#fff;stroke-width:1.8;stroke-linecap:round';
    path.setAttribute('d', 'M6 6l12 12M18 6 6 18');
    svg.append(path);
    b.append(svg);
    b.onclick = dismiss;
    return b;
  }

  /** The shop's page drawn again, at its place: on close, or when the shop opens something over the try-on. Once. */
  function wake() {
    const still = scrollY === scrolled[1]; // read first: Safari moves the scroll as the parts come back
    // ponytail: a style attribute comes back as the browser writes it ("background: #000" as "…rgb(0, 0, 0);"); putting
    // back the whole attribute would undo what the shop changed in it while the try-on was open
    for (const [part, shown, size] of rested) {
      part.style.contentVisibility = shown;
      part.style.containIntrinsicSize = size;
      if (!part.getAttribute('style')) part.removeAttribute('style'); // as it was: no empty attribute left behind
    }
    rested = [];
    if (scrolled[0] !== scrolled[1] && still) scrollTo({ top: scrolled[0], behavior: 'instant' }); // (unless the shop has scrolled since)
    scrolled = [0, 0];
  }
  // Something of the shop's going over the try-on (a cart dialog, a popover) would be invisible in a part at rest, and
  // a modal one took every tap, the try-on's X too (Chrome).
  addEventListener('beforetoggle', (e) => e.target !== overlay && /** @type {any} */ (e).newState === 'open' && wake(), true);
  // A browser whose <dialog> has no beforetoggle (older Safari) wakes on add to cart instead, which the shop may answer
  // with its cart. ponytail: once woken the page stays drawn till the try-on closes (rest it again when the shop's
  // dialog closes, if shops show one on every add).
  const told = (() => { let t = false; const d = document.createElement('dialog'); d.addEventListener('beforetoggle', () => (t = true)); d.show?.(); d.close?.(); return t; })();

  /** The try-on away and the shop's page as it was. By itself where the shop has swapped its whole page under an open try-on:
   * that page could not be scrolled, nor the try-on opened again. (The history entry stays then, for the next one: a step
   * back could undo the shop's own move.) */
  function clear() {
    wake(); // (before the dialog goes: focus returns to the "Try on" button, which must be drawn to take it)
    overlay?.close?.();
    overlay?.remove();
    overlay = frame = cross = undefined;
    ready = false;
    queue = [];
    document.documentElement.style.overflow = overflow;
    if (opener instanceof HTMLElement) opener.focus(); // back to the "Try on" button
  }

  /** @returns {Promise<void>} once the try-on's history entry is gone */
  function close() {
    const wasOpen = !!overlay;
    clear();
    if (!wasOpen || !history.state?.vto) return Promise.resolve(); // closed by Back: its entry is already gone
    return (closing = new Promise((resolve) => {
      const done = () => {
        removeEventListener('popstate', done);
        clearInterval(look);
        closing = undefined;
        resolve();
      };
      addEventListener('popstate', done);
      const look = setInterval(() => history.state?.vto || done(), 300); // (a shop's router can keep that event to itself)
      history.back(); // closed any other way: drop its entry, so the next Back leaves the page as expected
    }));
  }

  /** Closed by the shopper: the shop is told, as when the try-on's own X says so. */
  function dismiss() {
    close();
    dispatchEvent(new CustomEvent('vto:close', { detail: {} }));
  }

  addEventListener('popstate', () => overlay && !history.state?.vto && dismiss());

  // Messages sent before the try-on has loaded (VTO.open(sku); VTO.setRx(-2.5) in one go) wait for its 'vto:ready':
  // they used to be dropped.
  let ready = false;
  /** @type {object[]} */ let queue = [];
  // The page enlarged with two fingers (at the start screen, to read it): the try-on is told, it can't see that from its frame.
  let big = false; // as told
  function enlarged() {
    const now = (window.visualViewport?.scale ?? 1) > 1.01;
    if (frame && now !== big) send('vto:enlarged', { on: (big = now) });
  }
  window.visualViewport?.addEventListener('resize', enlarged);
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
    if (cross) { // it speaks: its own X is up, and drawn two frames from now (at once, Chrome showed a frame with neither)
      const ours = cross;
      cross = undefined;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (document.activeElement === ours) frame?.focus();
        ours.remove();
      }));
    }
    if (type === 'vto:close') close();
    if (type === 'vto:addToCart' && !told) wake(); // the shop may show its cart: where <dialog> has no beforetoggle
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
