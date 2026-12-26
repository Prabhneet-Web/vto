// Messages between the try-on and the client's website or app. Envelope: { v: 1, type, ...data }.
// Web: postMessage to the embedding page, only to one of the client's allowed origins (never '*'),
// and only accepting messages from it (a close alone goes out before that list is in: closeNow). Apps: the native
// channel the app installed (docs/integration.md).
// Face data never goes through here: only states, the messages the shopper is shown when something fails, frame/lens ids and
// add-to-cart, and to an app the picture its shopper saves (main.ts), which only the app can put on the phone.
export type Message = { v?: number; type: string; [key: string]: unknown };
type Native = { postMessage(message: string | object): void };

declare global {
  interface Window {
    ReactNativeWebView?: Native; // React Native (react-native-webview)
    VTO?: Native; // Flutter JavaScriptChannel('VTO')
    VTOAndroid?: Native; // Android addJavascriptInterface(..., "VTOAndroid")
    webkit?: { messageHandlers?: { vto?: Native } }; // iOS WKScriptMessageHandler "vto"
    vto?: { receive(message: Message): void }; // apps call this via evaluateJavascript
  }
}

/** The browser an app shows a link in (Instagram, Facebook and Messenger, TikTok, Snapchat; on Android any app's WebView):
 * it has no camera settings of its own, and a new tab stays inside it. Its menu opens the page in the phone's browser. */
export const inApp = /Instagram|FBA[NV]|FB_IAB|TikTok|musical_ly|BytedanceWebview|Snapchat|; wv\)/i.test(navigator.userAgent);

/** What this page is in: a client's page (at `ancestor`), an app (its message channel), or a tab of its own. */
export function holder() {
  const embedded = window.parent !== window;
  const ancestor = location.ancestorOrigins?.[0] ?? (document.referrer ? new URL(document.referrer).origin : '');
  const ios = window.webkit?.messageHandlers?.vto;
  const native = window.ReactNativeWebView ?? window.VTO ?? window.VTOAndroid ?? ios;
  const send = (parentOrigin: string | undefined, type: string, data: Record<string, unknown> = {}) => {
    const message = { v: 1, type, ...data };
    if (parentOrigin) window.parent.postMessage(message, parentOrigin);
    native?.postMessage(native === ios ? message : JSON.stringify(message)); // only iOS takes objects
  };
  return { embedded, ancestor, native, send };
}

/** Closes the try-on with the client's list of sites still on its way: "Maybe Later" did nothing until it was in, up to
 * 25 s on a slow line (review, Dec 2026). The page around this one needs no looking up for that: the browser lets only
 * the client's sites hold it (frame-ancestors, tools/build-clients.mjs), and the message says nothing else. */
export function closeNow() {
  const { embedded, ancestor, send } = holder();
  send(embedded ? ancestor : undefined, 'vto:close');
}

export function createBridge(allowedOrigins: string[], onMessage: (m: Message) => void) {
  const { embedded, ancestor, native, send } = holder();
  // (or a page on the developer's own computer: a new shop tries it there first, as sdk.js and frame-ancestors allow)
  const allowed = (origin: string) => allowedOrigins.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  const parentOrigin = embedded && allowed(ancestor) ? ancestor : undefined;

  addEventListener('message', (e) => {
    if (e.source === window.parent && allowed(e.origin) && e.data?.v === 1) onMessage(e.data);
  });
  window.vto = { receive: onMessage }; // apps (WebView): vto.receive({ type: 'vto:setFrame', sku })

  return {
    /** Inside a client's site or app (so "Add to cart" and "Close" mean something). */
    hosted: Boolean(parentOrigin || native),
    /** Inside an app's WebView: a link can't open a new tab there. */
    native: Boolean(native),
    send: (type: string, data?: Record<string, unknown>) => send(parentOrigin, type, data),
  };
}
