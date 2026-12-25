// For a browser too old for the try-on: iPhones up to iOS 16.3 above all. It can't read the app's own script (src/main.ts),
// so nothing of that runs, and the start screen stood there with dead buttons and no way out (review, Dec 2026). This one is
// written in the JavaScript of its day (no build step touches it), says so and tells the client's page.
// It looks at what the browser can do, never at how long anything takes: a good phone on a slow line is no old browser.
(function () {
  var CANNOT = "This browser can't run the try-on. Please update it, or try another browser."; // a text of src/words
  function old() {
    if (document.readyState === 'loading') return document.addEventListener('DOMContentLoaded', old);
    function $(id) {
      return document.getElementById(id);
    }
    var words = $('words') && JSON.parse($('words').textContent).words; // the page's, if it isn't in English
    $('message').textContent = (words && words[CANNOT]) || CANNOT;
    $('consent').hidden = true;
    $('message').hidden = false;
    // As src/bridge.ts: to the client's page around this one, or to its app
    var page = window.parent !== window && ((location.ancestorOrigins || [])[0] || document.referrer.split('/').slice(0, 3).join('/'));
    var ios = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.vto;
    var app = window.ReactNativeWebView || window.VTO || window.VTOAndroid || ios;
    function send(type) {
      var message = { v: 1, type: type };
      if (page) window.parent.postMessage(message, page);
      if (app) app.postMessage(app === ios ? message : JSON.stringify(message));
    }
    $('close').hidden = !page && !app;
    $('close').onclick = function () {
      send('vto:close');
    };
    send('vto:unsupported'); // the client shows its product photos
  }
  // The tracker's engine needs SIMD, which every browser that reads the app's script has: Safari has both since 16.4. (The
  // smallest program that uses it, as MediaPipe asks. Without WebAssembly at all, the app's script says the same itself.)
  var simd = [0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11];
  if (typeof WebAssembly === 'object' && !WebAssembly.validate(new Uint8Array(simd))) return old();
  // The few others that have it and still can't read the script (Chrome 91 to 93, Firefox 89 to 92): asked once the page is
  // done with it. One that ran is not run again; one lost on the way is asked for again, and is no old browser.
  window.addEventListener('load', function () {
    import(document.querySelector('script[type=module]').src).catch(function (e) {
      if (e instanceof SyntaxError) old();
    });
  });
})();
