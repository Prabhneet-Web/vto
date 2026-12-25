import { expect, test, vi } from 'vitest';

// Which browsers are an app's own (their users are told to open the page in the phone's browser) and which are not.
const inApp = async (userAgent: string) => {
  vi.resetModules();
  vi.stubGlobal('navigator', { userAgent });
  return (await import('./bridge')).inApp;
};
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; SM-S921B';
test.each([
  ['Instagram, iPhone', `${IPHONE} Mobile/22F76 Instagram 385.0.0.31.59 (iPhone16,1; iOS 18_5; en_AE; en; scale=3.00; 1179x2556)`, true],
  ['Facebook, iPhone', `${IPHONE} Mobile/22F76 [FBAN/FBIOS;FBAV/516.0.0.46.105;FBBV/741]`, true],
  ['Facebook, Android', `${ANDROID}; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/137.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/516.0.0.0;]`, true],
  ['TikTok, iPhone', `${IPHONE} Mobile/22F76 musical_ly_39.8.0 BytedanceWebview/d8a21c6`, true],
  ['Snapchat, iPhone', `${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1 Snapchat/13.40.0.40 (like Safari/8621.2.5, panda)`, true],
  ["any app's WebView, Android", `${ANDROID} Build/AP3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/137.0 Mobile Safari/537.36`, true],
  ['Safari, iPhone', `${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`, false],
  ['Chrome, iPhone', `${IPHONE} CriOS/137.0 Mobile/15E148 Safari/604.1`, false],
  ['Chrome, Android', `${ANDROID}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0 Mobile Safari/537.36`, false],
  ['Samsung Internet', `${ANDROID}) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0 Mobile Safari/537.36`, false],
])('%s', async (_, userAgent, is) => expect(await inApp(userAgent)).toBe(is));
