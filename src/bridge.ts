// Messages between the try-on and the client's website or app. Envelope: { v: 1, type, ...data }.
// Web: postMessage to the embedding page, only to one of the client's allowed origins (never '*'),
// and only accepting messages from it. Apps: the native channel the app installed (docs/integration.md).
// Face data never goes through here: only states, frame/lens ids and add-to-cart.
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

export function createBridge(allowedOrigins: string[], onMessage: (m: Message) => void) {
  const embedded = window.parent !== window;
  const ancestor = location.ancestorOrigins?.[0] ?? (document.referrer ? new URL(document.referrer).origin : '');
  const parentOrigin = embedded && allowedOrigins.includes(ancestor) ? ancestor : undefined;
  const ios = window.webkit?.messageHandlers?.vto;
  const native = window.ReactNativeWebView ?? window.VTO ?? window.VTOAndroid ?? ios;

  addEventListener('message', (e) => {
    if (e.source === window.parent && allowedOrigins.includes(e.origin) && e.data?.v === 1) onMessage(e.data);
  });
  window.vto = { receive: onMessage }; // apps (WebView): vto.receive({ type: 'vto:setFrame', sku })

  return {
    /** Inside a client's site or app (so "Add to cart" and "Close" mean something). */
    hosted: Boolean(parentOrigin || native),
    /** Inside an app's WebView: a link can't open a new tab there. */
    native: Boolean(native),
    embedded,
    send(type: string, data: Record<string, unknown> = {}) {
      const message = { v: 1, type, ...data };
      if (parentOrigin) window.parent.postMessage(message, parentOrigin);
      native?.postMessage(native === ios ? message : JSON.stringify(message)); // only iOS takes objects
    },
  };
}
