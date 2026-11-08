package com.vto.test.vto_webview_test

import android.Manifest
import android.os.Bundle
import io.flutter.embedding.android.FlutterActivity

class MainActivity : FlutterActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // The app must hold the OS camera permission before its WebView can grant camera to the page.
        // Returns immediately without a dialog if it's already granted.
        requestPermissions(arrayOf(Manifest.permission.CAMERA), 0)
    }
}
