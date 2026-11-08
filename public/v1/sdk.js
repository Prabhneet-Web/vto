// @ts-check
// Virtual try-on for client websites. Add once per page:
//   <script src="https://vto.example.com/v1/sdk.js" data-client="your-id" async></script>
// Put data-vto-sku="SKU" (and the `hidden` attribute) on any button: the SDK shows it only when that SKU
// has a 3D model, and opens the try-on full-screen when it's tapped.
// Events on window: vto:addtocart {sku, lens} · vto:close · vto:state {state} · vto:ready
// API: window.VTO.open(sku) · window.VTO.close() · window.VTO.setFrame(sku)
(() => {
  const script = /** @type {HTMLScriptElement} */ (document.currentScript);
  const base = new URL(script.src).origin;
  const page = `${base}/c/${script.dataset.client}/`;
  /** @type {Set<string>} */
  let skus = new Set();
  /** @type {HTMLDivElement | undefined} */
  let overlay;
  /** @type {HTMLIFrameElement | undefined} */
  let frame;
  let overflow = '';

  const update = () =>
    document.querySelectorAll('[data-vto-sku]').forEach((el) => {
      if (el instanceof HTMLElement) el.hidden = !skus.has(el.dataset.vtoSku ?? '');
    });

  fetch(`${page}catalog.json`)
    .then((r) => r.json())
    .then((/** @type {{frames: {sku: string}[], contacts?: {sku: string}[]}} */ c) => {
      skus = new Set([...c.frames, ...(c.contacts ?? [])].map((p) => p.sku));
      update();
      new MutationObserver(update).observe(document.body, { childList: true, subtree: true }); // single-page shops
    })
    .catch(() => {}); // try-on unavailable: buttons stay hidden

  document.addEventListener('click', (e) => {
    const el = e.target instanceof Element ? e.target.closest('[data-vto-sku]') : null;
    if (el instanceof HTMLElement && el.dataset.vtoSku) {
      e.preventDefault();
      open(el.dataset.vtoSku);
    }
  });

  /** @param {string} sku */
  function open(sku) {
    if (overlay) return send('vto:setFrame', { sku });
    overlay = document.createElement('div');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Virtual try-on');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#000';
    frame = document.createElement('iframe');
    frame.src = `${page}?sku=${encodeURIComponent(sku)}`;
    frame.allow = 'camera; fullscreen; web-share';
    frame.title = 'Virtual try-on';
    frame.style.cssText = 'display:block;width:100%;height:100%;border:0';
    overlay.append(frame);
    document.body.append(overlay);
    overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    frame.focus();
  }

  function close() {
    overlay?.remove();
    overlay = frame = undefined;
    document.documentElement.style.overflow = overflow;
  }

  /** @param {string} type @param {Record<string, unknown>} [data] */
  function send(type, data = {}) {
    frame?.contentWindow?.postMessage({ v: 1, type, ...data }, base);
  }

  addEventListener('message', (e) => {
    if (e.origin !== base || !frame || e.source !== frame.contentWindow || e.data?.v !== 1) return;
    const { type, v, ...detail } = e.data;
    if (type === 'vto:close') close();
    dispatchEvent(new CustomEvent(String(type).toLowerCase(), { detail }));
  });

  /** @type {any} */ (window).VTO = { open, close, setFrame: (/** @type {string} */ sku) => send('vto:setFrame', { sku }) };
})();
