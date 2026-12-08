package id.klinlaundry.mobile

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.MimeTypeMap
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import java.io.FileNotFoundException

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility =
            View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        window.statusBarColor = Color.rgb(245, 249, 247)
        window.navigationBarColor = Color.rgb(245, 249, 247)
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)

        webView = WebView(this)
        webView.setBackgroundColor(Color.rgb(245, 249, 247))
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            defaultTextEncodingName = "UTF-8"
            useWideViewPort = true
            loadWithOverviewMode = false
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            allowFileAccess = false
            allowContentAccess = false
            javaScriptCanOpenWindowsAutomatically = false
        }
        webView.webViewClient = createWebViewClient()
        webView.webChromeClient = createWebChromeClient()
        setContentView(webView)

        if (Build.VERSION.SDK_INT >= 35) {
            webView.setOnApplyWindowInsetsListener { view, insets ->
                val systemBars = insets.getInsets(WindowInsets.Type.systemBars())
                view.setPadding(systemBars.left, systemBars.top, systemBars.right, systemBars.bottom)
                insets
            }
        }

        val initialUrl = urlForIntent(intent) ?: HOME_URL
        webView.loadUrl(initialUrl)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        urlForIntent(intent)?.let(webView::loadUrl)
    }

    @Deprecated("Deprecated in Android 13; retained for Android 8 compatibility.")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != FILE_PICK_REQUEST) return

        val selectedFiles = when {
            resultCode != RESULT_OK -> null
            data?.clipData != null -> Array(data.clipData!!.itemCount) { index ->
                data.clipData!!.getItemAt(index).uri
            }
            data?.data != null -> arrayOf(data.data!!)
            else -> null
        }
        fileChooserCallback?.onReceiveValue(selectedFiles)
        fileChooserCallback = null
    }

    @Deprecated("Use the platform back dispatcher on newer Android versions.")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }

    override fun onDestroy() {
        fileChooserCallback?.onReceiveValue(null)
        fileChooserCallback = null
        if (::webView.isInitialized) {
            webView.stopLoading()
            webView.loadUrl("about:blank")
            webView.clearHistory()
            webView.removeAllViews()
            webView.destroy()
        }
        super.onDestroy()
    }

    private fun createWebViewClient() = object : WebViewClient() {
        override fun shouldInterceptRequest(
            view: WebView?,
            request: WebResourceRequest
        ): WebResourceResponse? = serveLocalWebsiteAsset(request.url)

        override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest): Boolean =
            handleNavigation(request.url)
    }

    private fun serveLocalWebsiteAsset(uri: Uri): WebResourceResponse? {
        if (uri.scheme != "https" || uri.host != ASSET_HOST) return null

        val relativePath = Uri.decode(uri.encodedPath.orEmpty()).trimStart('/').ifBlank { "index.html" }
        if (relativePath.split('/').any { it == ".." || it == "." }) {
            return WebResourceResponse("text/plain", "UTF-8", 400, "Bad Request", emptyMap(), "Invalid path".byteInputStream())
        }

        return try {
            val extension = MimeTypeMap.getFileExtensionFromUrl(relativePath).lowercase()
            val mimeType = when (extension) {
                "html", "htm" -> "text/html"
                "js", "mjs" -> "text/javascript"
                "css" -> "text/css"
                "svg" -> "image/svg+xml"
                "json", "webmanifest" -> "application/json"
                else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension) ?: "application/octet-stream"
            }
            val encoding = if (
                mimeType.startsWith("text/") ||
                mimeType == "application/json" ||
                mimeType == "image/svg+xml"
            ) "UTF-8" else null
            WebResourceResponse(mimeType, encoding, assets.open(relativePath))
        } catch (_: FileNotFoundException) {
            WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", emptyMap(), "File not found".byteInputStream())
        } catch (_: Exception) {
            WebResourceResponse("text/plain", "UTF-8", 500, "Asset Error", emptyMap(), "Unable to load app content".byteInputStream())
        }
    }

    private fun createWebChromeClient() = object : WebChromeClient() {
        override fun onShowFileChooser(
            webView: WebView?,
            filePathCallback: ValueCallback<Array<Uri>>,
            fileChooserParams: FileChooserParams
        ): Boolean {
            fileChooserCallback?.onReceiveValue(null)
            fileChooserCallback = filePathCallback

            val acceptTypes = fileChooserParams.acceptTypes
                .flatMap { it.split(',') }
                .map(String::trim)
                .filter(String::isNotBlank)
            val contentType = acceptTypes.firstOrNull() ?: "*/*"
            val picker = Intent(Intent.ACTION_GET_CONTENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = contentType
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, fileChooserParams.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
            }

            return try {
                startActivityForResult(Intent.createChooser(picker, "Pilih berkas"), FILE_PICK_REQUEST)
                true
            } catch (_: ActivityNotFoundException) {
                fileChooserCallback?.onReceiveValue(null)
                fileChooserCallback = null
                Toast.makeText(this@MainActivity, "Tidak ada aplikasi untuk memilih berkas.", Toast.LENGTH_SHORT).show()
                false
            }
        }
    }

    private fun handleNavigation(uri: Uri): Boolean {
        if (uri.scheme == APP_SCHEME) {
            urlForDeepLink(uri)?.let(webView::loadUrl)
            return true
        }
        if (uri.scheme == "https" && uri.host == ASSET_HOST) return false

        val supabaseHost = Uri.parse(BuildConfig.SUPABASE_URL).host
        if (uri.scheme == "https" && uri.host == supabaseHost && uri.path == "/auth/v1/authorize") {
            val oauthUrl = uri.buildUpon().clearQuery().apply {
                uri.queryParameterNames
                    .filter { it != "redirect_to" }
                    .forEach { name ->
                        uri.getQueryParameters(name).forEach { value -> appendQueryParameter(name, value) }
                    }
                appendQueryParameter("redirect_to", AUTH_CALLBACK_URL)
            }.build()
            openExternalLink(oauthUrl)
            return true
        }

        if (uri.scheme == "http" || uri.scheme == "https" || uri.scheme == "mailto" || uri.scheme == "tel") {
            openExternalLink(uri)
        }
        return true
    }

    private fun openExternalLink(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "Tidak ada aplikasi untuk membuka tautan ini.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun urlForIntent(intent: Intent?): String? {
        val uri = intent?.data ?: return null
        if (uri.scheme != APP_SCHEME) return null
        return urlForDeepLink(uri)
    }

    private fun urlForDeepLink(uri: Uri): String? = when (uri.host) {
        "auth" -> {
            val builder = Uri.parse(HOME_URL).buildUpon()
            listOf("code", "error", "error_code", "error_description", "error_uri")
                .forEach { name -> uri.getQueryParameter(name)?.let { builder.appendQueryParameter(name, it) } }
            builder.build().toString()
        }
        "reset-password" -> {
            val fragment = uri.encodedFragment
            if (fragment.isNullOrBlank()) RESET_PASSWORD_URL else "$RESET_PASSWORD_URL#$fragment"
        }
        else -> null
    }

    companion object {
        private const val FILE_PICK_REQUEST = 4121
        private const val APP_SCHEME = "klinlaundry"
        private const val ASSET_HOST = "appassets.androidplatform.net"
        private const val HOME_URL = "https://appassets.androidplatform.net/index.html"
        private const val RESET_PASSWORD_URL = "https://appassets.androidplatform.net/reset-password.html"
        private const val AUTH_CALLBACK_URL = "klinlaundry://auth/callback"
    }
}
