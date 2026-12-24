// MediaPipe 1.2.2 posts usage statistics (task type, timings; no images) to Google every minute, with no option to
// turn it off. Refused here, so nothing is even attempted and "nothing leaves the device" holds by design. The page and
// each of its workers have a fetch of their own: refused on the page alone, the workers sent it for as long as tracking
// ran in them (Dec 2026). So both import this, first, before any of MediaPipe's code. fetch is all it sends with (its
// runtime's XMLHttpRequest only reads files, and it has no beacon or socket); the second lock is the browser's: the
// pages' security policy (tools/build-clients.mjs) and the workers' (public/_headers).
// ponytail: drop when MediaPipe gets a switch for it.
const ownFetch = self.fetch.bind(self);
self.fetch = (input, init) =>
  /^https:\/\/odml\.pa\.googleapis\.com\//.test(input instanceof Request ? input.url : String(input))
    ? Promise.reject(new TypeError('usage statistics are not sent'))
    : ownFetch(input, init);

export {};
