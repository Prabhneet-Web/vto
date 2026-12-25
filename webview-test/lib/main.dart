import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:gal/gal.dart';
import 'package:image_picker/image_picker.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';
import 'package:webview_flutter_wkwebview/webview_flutter_wkwebview.dart';

// Reference app integration (the Flutter snippet in docs/integration.md), also used for the M0 WebView test:
// does the hosted try-on get the camera inside Android WebView / iOS WKWebView, and do messages flow?
// flutter run --dart-define=VTO_URL=https://vto.<your-subdomain>.workers.dev/c/<client>/
const vtoUrl = String.fromEnvironment('VTO_URL');

void main() {
  assert(vtoUrl.isNotEmpty, 'Run with --dart-define=VTO_URL=https://...');
  runApp(const MaterialApp(home: TryOnPage()));
}

class TryOnPage extends StatefulWidget {
  const TryOnPage({super.key});

  @override
  State<TryOnPage> createState() => _TryOnPageState();
}

class _TryOnPageState extends State<TryOnPage> {
  final uri = Uri.parse(vtoUrl);
  late final WebViewController controller;

  @override
  void initState() {
    super.initState();
    final params = WebViewPlatform.instance is WebKitWebViewPlatform
        ? WebKitWebViewControllerCreationParams(
            allowsInlineMediaPlayback: true, // otherwise iOS opens the camera full-screen
            mediaTypesRequiringUserAction: const <PlaybackMediaTypes>{},
          )
        : const PlatformWebViewControllerCreationParams();
    controller = WebViewController.fromPlatformCreationParams(
      params,
      // Camera only, and only our page can ask: navigation is locked to our host below.
      onPermissionRequest: (r) =>
          r.types.contains(WebViewPermissionResourceType.camera) ? r.grant() : r.deny(),
    )
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      // Messages from the try-on: {v: 1, type: 'vto:ready' | 'vto:state' | 'vto:addToCart' | 'vto:savePicture' | 'vto:close', ...}
      ..addJavaScriptChannel('VTO', onMessageReceived: (m) => _onMessage(jsonDecode(m.message) as Map<String, dynamic>))
      ..setNavigationDelegate(NavigationDelegate(
        onNavigationRequest: (r) =>
            Uri.parse(r.url).host == uri.host ? NavigationDecision.navigate : NavigationDecision.prevent,
      ));
    final platform = controller.platform;
    if (platform is AndroidWebViewController) {
      platform.setMediaPlaybackRequiresUserGesture(false);
      // Android's WebView opens no photo picker of its own: without this "Use a photo" does nothing.
      platform.setOnShowFileSelector((_) async {
        final photo = await ImagePicker().pickImage(source: ImageSource.gallery);
        return [if (photo != null) Uri.file(photo.path).toString()];
      });
    }
    controller.loadRequest(uri); // Android's OS camera permission is requested in MainActivity.kt
  }

  void _onMessage(Map<String, dynamic> m) {
    debugPrint('VTO message: ${m['type']} ${m['sku'] ?? m['state'] ?? ''}');
    if (m['type'] == 'vto:addToCart') {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Added ${m['sku']}${m['lens'] == null ? '' : ' (${m['lens']} lenses)'}'))); // (no lens with contact lenses and lashes)
    }
    // "Save picture" on Android, where a page in an app can't save a file (on iPhones its share sheet does).
    if (m['type'] == 'vto:savePicture') Gal.putImageBytes(base64Decode((m['picture'] as String).split(',').last));
    if (m['type'] == 'vto:close') Navigator.of(context).maybePop();
  }

  /// Host → try-on, e.g. setFrame('SKU'): {type: 'vto:setFrame', sku} through window.vto.receive.
  void setFrame(String sku) => controller.runJavaScript('vto.receive(${jsonEncode({'type': 'vto:setFrame', 'sku': sku})})');

  @override
  Widget build(BuildContext context) => Scaffold(body: SafeArea(child: WebViewWidget(controller: controller)));
}
