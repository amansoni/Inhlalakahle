package org.inhlalakahle.chw

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import android.telephony.SmsManager
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (ContextCompat.checkSelfPermission(this, Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) {
      ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.SEND_SMS), 101)
    }
    val webView = WebView(this)
    webView.settings.javaScriptEnabled = true
    webView.settings.domStorageEnabled = true
    webView.settings.cacheMode = WebSettings.LOAD_CACHE_ELSE_NETWORK
    webView.addJavascriptInterface(AndroidSmsBridge(), "AndroidSmsBridge")
    webView.loadUrl("file:///android_asset/dist/index.html")
    setContentView(webView)
  }

  inner class AndroidSmsBridge {
    @JavascriptInterface
    fun sendDirectSms(phoneNumber: String, message: String) {
      val smsManager = getSystemService(SmsManager::class.java)
      smsManager.sendTextMessage(phoneNumber, null, message.take(160), null, null)
    }
  }
}
