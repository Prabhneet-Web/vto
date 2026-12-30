# Adding the virtual try-on to your website or app

Shoppers can try your glasses, coloured lenses, lashes and makeup on with their phone or laptop camera. All face processing happens on the shopper's device: no camera image or face data is sent anywhere, including to us. Your page only receives the product the shopper chose, glasses with their lens colour ("Add to cart") and simple events: its state, and a message when something fails. (An Android app also gets the picture its shopper saves, to put it in their photos: "Save picture", below.)

You will need:
- your **client id** and the try-on address, both from us (below: `your-id` and `https://vto.example.com`);
- the **website addresses** (origins) that will show the try-on, sent to us so we can allow them, for example `https://www.yourshop.com`;
- the **SKUs** of the products that you sent us. Buttons for any other SKU stay hidden automatically.

What each side does, in order, and ready pieces for **Shopify** and **WooCommerce**: [new-shop.md](new-shop.md).

## Website

1. Add the script once per page, anywhere:
   ```html
   <script src="https://vto.example.com/v1/sdk.js" data-client="your-id" async></script>
   ```
   If a speed plugin puts your scripts together, or into the page, leave this one out of it: it has to run from this tag.
2. Put `data-vto-sku` on any button, with `hidden`. The script shows the button only if the try-on has that SKU, glasses, lens, lashes or makeup:
   ```html
   <button data-vto-sku="SKU123" hidden>Try on</button>
   ```
   Capital or small letters make no difference. A button given another SKU (a colour or a shade picked on the same page) is checked again by itself.
   Tapping the button opens the try-on full-screen over your page. On a filtered product list, put the list's SKUs
   on an element around its buttons, and the try-on shows only those (apps: add `&only=SKU123,SKU456` to the address):
   ```html
   <div data-vto-only="SKU123 SKU456">…your product cards…</div>
   ```
   Inside a web component (shadow DOM) the script can't show or hide a button: leave out `hidden` there, and put it only
   on products that the try-on has. A tap on it opens the try-on as anywhere else.
   If your own styles show the button before the script has checked it (a `display` on your button class does), add
   `[data-vto-sku][hidden] { display: none !important }`.
3. Listen for add-to-cart:
   ```js
   addEventListener('vto:addtocart', (e) => myCart.add(e.detail.sku, { lens: e.detail.lens }));
   ```
   `e.detail.sku` is spelled as on the list you sent us. If your shop writes it with other capitals, look your product up
   without minding them (`e.detail.sku.toLowerCase()`).

**A link that opens the try-on.** Add `?tryon=SKU123` to any page of your shop that has the script, and it opens with the
try-on on that product: for an ad, a QR code in your shop window, a message to a customer. The start screen still asks
before the camera. It opens once: closed, loaded again or copied from the address bar, your page is your page as usual. An
unknown SKU opens nothing. Best is the product's own page: where that has the SKU in a `data-vto-only`, the try-on shows those
products only, as from the button there.

**Sold out.** The try-on doesn't know your stock. Leave `data-vto-sku` off a sold-out product's button and its SKU out of
`data-vto-only`, or answer its `vto:addtocart` with your own "Sold out".

**The try-on in your languages.** Your client file can carry your start screen's words per language
(`consent`: title, lead, terms with the privacy link marked `{like this}`, the privacy page's address, and the
Agree / Maybe Later buttons). The first language is at your try-on address; each other one at `/c/your-id/<lang>/`
(`ar` is right to left). The script opens the one matching your page's `<html lang>`; apps add `<lang>/` themselves.
"Maybe Later" closes the try-on. Without `consent` you get the standard screen, in English.

In Arabic, everything after the start screen is in Arabic too, for a screen reader as well: tabs, buttons, tints, the
fit, hints and errors. Your products show the Arabic names we hold for them, taken from your shop. If you send us your
product list, each product can carry its own, which comes first (`group`: a lens's collection or a shade's range; `best`: a few words of your own beside a shade's name):
```json
{ "sku": "LENS-1", "name": "Blue & Aqua Sky Blue", "group": "Blue & Aqua", "names": { "ar": { "name": "أزرق سماوي", "group": "أزرق ومائي" } } }
```
What has neither is shown in English. The events you receive are the same in every language.

**Compare.** Your shoppers can see 2 to 4 pairs of glasses, coloured lenses, lash styles or shades of makeup on themselves at once: makeup by its kind, lipstick beside lipstick, kajal beside kajal. Nothing changes for your page: "Add to cart" sends the one they marked, as always, a pair with its lens colour. What your page sends goes the same way: `vto:setFrame` with a product of the kind they compare, and `vto:setLens`, go on the marked one (another kind ends Compare); `vto:setRx` and `vto:setPd` are for all of them.

Other events on `window`:
- `vto:ready`: the try-on loaded.
- `vto:state`: `detail.state` is `live`, `photo`, `review` or `off`.
- `vto:close`: the shopper closed it (not sent when your page calls `VTO.close()`).
- `vto:error`: the shopper got a message in place of the try-on, for example that the camera is blocked or a photo couldn't be read. `detail.message` is that message, always in English. (Nothing is sent when the try-on couldn't load at all.)
- `vto:unsupported`: the browser can't run it, so keep showing your product photos. The try-on says so too, and stays open until it is closed.

While the try-on is open, your page behind it is not drawn: scripts that watch it (an IntersectionObserver,
impression analytics, a sticky bar) see it leave, and come back when the try-on closes. A cart dialog or popover you
open from `vto:addtocart` does show over the try-on (your page is drawn again for it).

From the first moment the try-on has an X, in the shopper's language, also on a slow connection or when it can't load at
all. The script shows it until the try-on's own is there; closing by it sends `vto:close` like any other close, so it can
come before `vto:ready`.

**Counting what the try-on does.** We count nothing. With these events your own statistics can, under the consent you already
ask for there:
```js
const count = (name, data) => gtag('event', name, data); // Google Analytics here; or your own
let opened = 0, seen = {};
addEventListener('vto:ready', () => {
  [opened, seen] = [Date.now(), {}];
  count('tryon_open'); // the start screen: some leave it there
});
addEventListener('vto:state', ({ detail: { state } }) => { // they saw it on themselves: by camera, or on a photo
  if (!seen[state] && (state === 'live' || state === 'photo')) count(`tryon_${state}`); // once a visit
  seen[state] = true;
});
addEventListener('vto:addtocart', (e) => count('tryon_add_to_cart', { sku: e.detail.sku }));
addEventListener('vto:error', (e) => count('tryon_error', { message: e.detail.message }));
addEventListener('vto:close', () => opened && count('tryon_close', { seconds: Math.round((Date.now() - opened) / 1000) }));
```

Optional API:
- `VTO.open('SKU123')` opens the try-on; `VTO.open('SKU123', 'SKU123 SKU456')` opens it showing only those.
- `VTO.setFrame('SKU456')` puts another product on while it's open: glasses, and as well a lens, lashes or makeup.
- `VTO.setRx(-2.5)` previews the shopper's prescription (dioptres, −8 to +6) (call it any time after `VTO.open`, even straight away): strong lenses change how big the eyes look. The shopper can also pick it in the try-on. Apps: add `&rx=-2.5` to the address, or run `vto.receive({ type: 'vto:setRx', sph: -2.5 })`.
- `VTO.setPd(63)` gives the shopper's PD (pupillary distance, mm, from their prescription) if you have it. Frames are then sized exactly to their face; without it, size is estimated from the eyes, typically within a few percent. Apps: add `&pd=63` to the address, or run `vto.receive({ type: 'vto:setPd', mm: 63 })`.
- `VTO.close()` closes it.

**On your own computer** the script works at any `http://localhost` or `http://127.0.0.1` address, without telling us. No client
id yet? Use `data-client="demo"` with the SKUs `DEMO-ROUND-49` (glasses) and `DEMO-CL-HAZEL` (a coloured lens). Any other
test address (a staging site, a preview) has to be on your list: send it to us.

**Nothing shows?** The browser's console says why, in a line that starts with "Virtual try-on unavailable":

| It says | So |
|---|---|
| `… is not on this client's list of sites` | Send us that address, as the line shows it. |
| `no client "…"` | The id in `data-client` is mistyped, or not released yet. |
| `its script tag, with data-client, is not on the page` | A speed plugin has put the script together with others: leave it out of that plugin. |
| `this browser is too old for it` | The buttons stay hidden there on purpose. |
| Nothing | The script runs, but the button's SKU isn't in your list: compare it with `https://vto.example.com/c/your-id/catalog.json`. Or the script didn't load: look for a refused address in the console. |

**If your site uses a Content Security Policy**, add our address to these directives:
```
script-src https://vto.example.com; frame-src https://vto.example.com; connect-src https://vto.example.com
```
Your page must not block the camera for frames. If you send a `Permissions-Policy` header, it must allow `camera=(self "https://vto.example.com")`. If the camera is blocked, the try-on offers a photo upload and "Open in a new tab".

**Head start on your own domain.** When the try-on runs on your domain (for example `tryon.yourshop.com` for `yourshop.com`), the script downloads its files a few seconds after a Try on button is on screen, or less than a screen away: about 7 MB, or 8 MB for shops with glasses, once per device. Tapping Try on then doesn't wait for them. Phones saving data or on a 2G/3G connection are skipped, and so are Safari and Firefox, which don't report their connection (Safari also doesn't keep files this big). On another domain, browsers keep a separate copy per site, so the script doesn't do this.

## Apps

Your app opens one URL in a WebView: `https://vto.example.com/c/your-id/?sku=SKU123`. New products and fixes reach your app without an app update. Each snippet below does five things:
1. allows inline camera video;
2. grants the camera only to the try-on;
3. keeps the WebView on our address;
4. receives messages as JSON `{ v: 1, type, ... }`, with the same types as the website events (`vto:addToCart`, `vto:close`, `vto:state`, `vto:ready`, `vto:error`, `vto:unsupported`), plus `vto:privacy` when your start screen has a privacy link (below): show your own privacy page. In `vto:addToCart`, `lens` comes with glasses only, not with coloured lenses, lashes or makeup;
5. on Android, makes "Use a photo" and "Save picture" work, which a WebView can't do by itself: the app opens the photo picker, and saves the picture that `vto:savePicture` brings (`picture`: a JPEG as a `data:` address). It comes only when the shopper taps "Save picture": keep it on their phone. On iPhones the page's own share sheet saves it.

On `vto:close`, close the screen the WebView is in, as the snippets do: the page behind the X is black. An app that keeps
the WebView for the next time runs `vto.receive({ type: 'vto:close' })` in it after that message: it is back at its start screen,
with the camera off.

To switch frames from the app, run this JavaScript in the WebView:
```js
vto.receive({ type: 'vto:setFrame', sku: 'SKU456' })
```

### Android (Kotlin)
Add `<uses-permission android:name="android.permission.CAMERA" />` to the manifest, and to this activity there
`android:configChanges="orientation|screenSize|smallestScreenSize|screenLayout|keyboardHidden|uiMode"`: without it Android makes
it anew when the phone is turned, and the try-on starts again. For "Save picture" on Android 9 and older, also `WRITE_EXTERNAL_STORAGE` with `android:maxSdkVersion="28"`, and ask for it before saving.
```kotlin
class TryOnActivity : AppCompatActivity() {
    private val vto = Uri.parse("https://vto.example.com/c/your-id/?sku=SKU123")
    private var photo: ValueCallback<Array<Uri>>? = null // "Use a photo": the page waits for it, also for none
    private val pickPhoto = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        photo?.onReceiveValue(if (uri == null) null else arrayOf(uri))
        photo = null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val web = WebView(this)
        setContentView(FrameLayout(this).apply { // from Android 15 an app is drawn under the clock too, where the X takes no tap
            setBackgroundColor(Color.BLACK)
            fitsSystemWindows = true
            addView(web)
        })
        web.settings.javaScriptEnabled = true
        web.settings.mediaPlaybackRequiresUserGesture = false
        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) { // camera only, only for the try-on
                if (request.origin.host == vto.host && PermissionRequest.RESOURCE_VIDEO_CAPTURE in request.resources) {
                    request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                } else request.deny()
            }
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                photo?.onReceiveValue(null)
                photo = callback
                pickPhoto.launch("image/*")
                return true
            }
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest) = req.url.host != vto.host
        }
        web.addJavascriptInterface(object {
            @JavascriptInterface fun postMessage(json: String) {
                val m = JSONObject(json)
                runOnUiThread {
                    when (m.getString("type")) {
                        "vto:addToCart" -> addToCart(m.getString("sku"), m.optString("lens")) // lens: "" but for glasses
                        "vto:savePicture" -> savePicture(m.getString("picture"))
                        "vto:privacy" -> openPrivacyPage() // your own, as addToCart
                        "vto:close" -> finish()
                    }
                }
            }
        }, "VTOAndroid")
        // The app needs the OS camera permission before the WebView can pass it on.
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) web.loadUrl(vto.toString())
        else registerForActivityResult(ActivityResultContracts.RequestPermission()) { web.loadUrl(vto.toString()) }
            .launch(Manifest.permission.CAMERA)
    }

    private fun savePicture(picture: String) { // into the phone's photos
        val uri = contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, "try-on.jpg")
            put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
        }) ?: return
        contentResolver.openOutputStream(uri)?.use { it.write(Base64.decode(picture.substringAfter(','), Base64.DEFAULT)) }
    }
}
```
To switch frames: `web.evaluateJavascript("vto.receive({type:'vto:setFrame',sku:'SKU456'})", null)`.

### iOS (Swift)
This needs iOS 16.4 or later: the face tracker's engine doesn't run before it. On an older iPhone the page says so and sends `vto:unsupported`; keep showing your product photos there. Add `NSCameraUsageDescription` to `Info.plist`, and `NSPhotoLibraryAddUsageDescription`: "Save picture" opens the share sheet, and without it iOS closes your app on "Save Image".
```swift
final class TryOnViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    private let vto = URL(string: "https://vto.example.com/c/your-id/?sku=SKU123")!
    private var web: WKWebView!

    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true // otherwise the camera opens full-screen
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name: "vto") // window.webkit.messageHandlers.vto
        web = WKWebView(frame: view.bounds, configuration: config)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.navigationDelegate = self
        web.uiDelegate = self
        view.addSubview(web)
        web.load(URLRequest(url: vto))
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        // Avoids a retain cycle. Only when it is closed: a photo picker or another screen over it makes it disappear too, and
        // back from there its X and "Add to cart" would do nothing.
        guard isBeingDismissed || isMovingFromParent || navigationController?.isBeingDismissed == true else { return }
        web.configuration.userContentController.removeScriptMessageHandler(forName: "vto")
    }

    // Camera only, and only for the try-on.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(origin.host == vto.host && type == .camera ? .grant : .deny)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.host == vto.host ? .allow : .cancel)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let m = message.body as? [String: Any], let type = m["type"] as? String else { return }
        if type == "vto:addToCart" { addToCart(sku: m["sku"] as? String, lens: m["lens"] as? String) }
        if type == "vto:privacy" { openPrivacyPage() } // your own, as addToCart
        if type == "vto:close" { dismiss(animated: true) }
    }
}
```
To switch frames: `web.evaluateJavaScript("vto.receive({type:'vto:setFrame',sku:'SKU456'})")`.

### Flutter
Use `webview_flutter` 4.14.1, plus `webview_flutter_android` and `webview_flutter_wkwebview`. For "Use a photo" and "Save picture" on Android, also `image_picker` and `gal`. Set up the same Android manifest permissions and iOS `Info.plist` entries as above. On Android, request the camera permission when your activity starts. A complete working app is in [`webview-test/`](../webview-test/lib/main.dart).
```dart
final controller = WebViewController.fromPlatformCreationParams(
  WebViewPlatform.instance is WebKitWebViewPlatform
      ? WebKitWebViewControllerCreationParams(allowsInlineMediaPlayback: true, mediaTypesRequiringUserAction: const {})
      : const PlatformWebViewControllerCreationParams(),
  onPermissionRequest: (r) => r.types.contains(WebViewPermissionResourceType.camera) ? r.grant() : r.deny(),
)
  ..setJavaScriptMode(JavaScriptMode.unrestricted)
  ..addJavaScriptChannel('VTO', onMessageReceived: (m) {
    final msg = jsonDecode(m.message);
    if (msg['type'] == 'vto:addToCart') addToCart(msg['sku'], msg['lens']);
    if (msg['type'] == 'vto:savePicture') Gal.putImageBytes(base64Decode(msg['picture'].split(',').last)); // Android
    if (msg['type'] == 'vto:privacy') openPrivacyPage(); // your own, as addToCart
    if (msg['type'] == 'vto:close') Navigator.of(context).pop();
  })
  ..setNavigationDelegate(NavigationDelegate(
    onNavigationRequest: (r) => Uri.parse(r.url).host == 'vto.example.com' ? NavigationDecision.navigate : NavigationDecision.prevent,
  ))
  ..loadRequest(Uri.parse('https://vto.example.com/c/your-id/?sku=SKU123'));
final platform = controller.platform;
if (platform is AndroidWebViewController) {
  platform.setMediaPlaybackRequiresUserGesture(false);
  platform.setOnShowFileSelector((_) async { // "Use a photo"
    final photo = await ImagePicker().pickImage(source: ImageSource.gallery);
    return [if (photo != null) Uri.file(photo.path).toString()];
  });
}
```

### React Native
Use `react-native-webview` 14 or later (it opens the photo picker by itself). Set up the iOS `Info.plist` entries as above. On Android, add the manifest permission and request it with `PermissionsAndroid` before opening the screen.
```jsx
<WebView
  ref={web}
  source={{ uri: 'https://vto.example.com/c/your-id/?sku=SKU123' }}
  allowsInlineMediaPlayback
  mediaPlaybackRequiresUserAction={false}
  mediaCapturePermissionGrantType="grantIfSameHostElseDeny"
  originWhitelist={['https://vto.example.com']}
  onShouldStartLoadWithRequest={(r) => r.url.startsWith('https://vto.example.com/')}
  onMessage={(e) => {
    const m = JSON.parse(e.nativeEvent.data);
    if (m.type === 'vto:addToCart') addToCart(m.sku, m.lens);
    if (m.type === 'vto:savePicture') savePicture(m.picture); // Android: write it to the phone's photos, with your file library
    if (m.type === 'vto:privacy') openPrivacyPage(); // your own, as addToCart
    if (m.type === 'vto:close') navigation.goBack();
  }}
/>
```
To switch frames: `web.current.injectJavaScript("vto.receive({type:'vto:setFrame',sku:'SKU456'}); true;")`.

## Supported devices
- **Browsers:** current Chrome, Safari, Edge, Firefox and Samsung Internet, on any device with WebGL 2 and a camera. The page must be served over HTTPS.
- **iPhone (Safari and apps):** iOS 16.4 or later. On an older one your Try on buttons stay hidden; opened by `VTO.open` or in an app, the try-on says that the browser can't run it, and sends `vto:unsupported`.
- **Inside Instagram, Facebook, TikTok, Snapchat:** if the app doesn't pass the camera on, the shopper is told to open the page in the phone's browser from the app's menu, or to use a photo.
- **Android apps:** an up-to-date Android System WebView.
- **No camera, or camera refused:** the shopper can upload a photo instead.
- **Slow phones:** quality lowers automatically, and the shopper is offered photo mode if needed.

## Your privacy policy
You can describe it like this, naming what you sell (glasses, coloured lenses, lashes, makeup). Have your lawyer confirm the wording for your countries:

> The virtual try-on uses your camera to place glasses on your face. Your camera image and face measurements are processed only on your device, are not recorded or sent to us or our provider, and are discarded when you close the try-on.

The try-on shows its own consent screen before the camera starts.

The shopper's browser remembers which products they tried on (the SKUs, nothing about the face) until your page's tab is closed, so that the try-on opened again has them beside the product. Neither you nor we get that list.

## Makeup
Lipsticks, blushes, highlighters, contours, concealers, matte or dewy finishes, eyeliners, kajals, mascaras, brow tints, bindis and face stones. A shopper can wear one of each at once, beside glasses or a lens, and lashes, and set how strongly each is on; the cart gets the one in view.

**Whole looks.** Name a few and we list them: "Evening Glam" is this lipstick, that blush and this eyeliner. One tap puts all of it on, and every piece can be changed after it. A look that you sell as a set has a SKU of its own: Add to cart sends that one, and `data-vto-sku` with it opens the try-on in the look. Without one, the shopper adds the pieces one by one.

Makeup needs no pictures: each shade's SKU, name, kind and colour (the maker's `#rrggbb`, or a photo of a swatch), and for a lipstick its finish, for a line, a brow or a bindi its shape. What to send for each kind, and how to photograph a swatch: [upload-guide.md](upload-guide.md#makeup).

The colour, and how much of it, come from your list only. The try-on never reads a shopper's skin to choose a shade, and never tells them which one they need. A few words of your own can stand beside a shade's name (`best`): what it does ("Stays on for eight hours"), not whose skin it is for.

A screen can't promise a shade: the camera, the light in the room and the screen each change it a little. In your own words to shoppers, say "See how it may look, and compare shades side by side", never "your exact shade".

## Adding frames
For each frame, send us its SKU, printed size (for example 52-18-140), lens options and a 3D model: your supplier's CAD files, a GLB made to our model rules, or product photos for us to model from. The full checklist and the model rules are in [Supplying frames](frame-models.md).

We check every model against the real measurements before it goes live.
