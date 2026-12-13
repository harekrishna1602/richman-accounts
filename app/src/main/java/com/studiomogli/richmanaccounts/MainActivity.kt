package com.studiomogli.richmanaccounts

import android.annotation.SuppressLint
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.pdf.PdfDocument
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.ceil
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity() {

    private lateinit var rootContainer: FrameLayout
    private lateinit var webView: WebView
    private lateinit var filePicker: RichmanFilePicker

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Required so offscreen WebView captures full A4 document cleanly
        WebView.enableSlowWholeDocumentDraw()

        rootContainer = FrameLayout(this)
        webView = WebView(this)
        rootContainer.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(rootContainer)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = true
            builtInZoomControls = false
            displayZoomControls = false
            cacheMode = WebSettings.LOAD_DEFAULT
            useWideViewPort = true
            loadWithOverviewMode = true
        }

        filePicker = RichmanFilePicker(this)
        webView.webViewClient = WebViewClient()
        webView.webChromeClient = filePicker.createWebChromeClient()
        webView.addJavascriptInterface(RichmanBridge(this, webView), "RichmanNative")
        webView.loadUrl("file:///android_asset/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript("window.handleAndroidBack ? window.handleAndroidBack() : false") { result ->
                    if (result != "true") {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        })
    }

    private fun sendCallbackToJs(callbackId: String, payload: JSONObject) {
        val idQuoted = JSONObject.quote(callbackId)
        val payloadQuoted = JSONObject.quote(payload.toString())
        val js = "window.__raNativeCallback && window.__raNativeCallback($idQuoted, $payloadQuoted);"
        runOnUiThread {
            webView.evaluateJavascript(js, null)
        }
    }

    inner class RichmanBridge(
        private val context: Context,
        private val view: WebView
    ) {

        @JavascriptInterface
        fun exportPdf(jobName: String) {
            runOnUiThread {
                val safeName = jobName.ifBlank { "Richman_Invoice" }
                val printManager = context.getSystemService(Context.PRINT_SERVICE) as PrintManager
                val printAdapter = view.createPrintDocumentAdapter(safeName)
                val attributes = PrintAttributes.Builder()
                    .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                    .setResolution(PrintAttributes.Resolution("pdf", "pdf", 300, 300))
                    .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                    .build()
                printManager.print(safeName, printAdapter, attributes)
            }
        }

        /**
         * Density-safe A4 PDF renderer:
         * Measures actual CSS-to-physical pixel ratio on the current phone so high-DPI screens
         * never clip the right side or split a single-page invoice across 3 pages.
         */
        @SuppressLint("SetJavaScriptEnabled")
        @JavascriptInterface
        fun saveHtmlAsPdf(htmlContent: String, fileName: String, callbackId: String) {
            val safeBase = fileName.replace(Regex("[^a-zA-Z0-9_-]"), "_").ifBlank { "Richman_Invoice" }
            val finalName = if (safeBase.endsWith(".pdf", ignoreCase = true)) safeBase else "$safeBase.pdf"

            runOnUiThread {
                try {
                    val a4CssW = 794
                    val a4CssH = 1123
                    val initScalePct = 150 // 1.5x = 1191 x 1685 px (crisp 144 DPI, low RAM)
                    val initWpx = (a4CssW * initScalePct) / 100
                    val initHpx = (a4CssH * initScalePct) / 100

                    val pdfView = WebView(context).apply {
                        alpha = 0f
                        isClickable = false
                        isFocusable = false
                        setLayerType(View.LAYER_TYPE_SOFTWARE, null)
                        setInitialScale(initScalePct)
                        settings.javaScriptEnabled = true
                        settings.useWideViewPort = false
                        settings.loadWithOverviewMode = false
                        settings.textZoom = 100
                        settings.defaultTextEncodingName = "utf-8"
                    }

                    rootContainer.addView(pdfView, 0, FrameLayout.LayoutParams(initWpx, initHpx))
                    val captured = AtomicBoolean(false)

                    fun cleanupPdfView() {
                        try {
                            rootContainer.removeView(pdfView)
                            pdfView.destroy()
                        } catch (_: Exception) {}
                    }

                    fun drawAndSave(targetWpx: Int, targetHpx: Int, pageHpx: Int) {
                        try {
                            pdfView.scrollTo(0, 0)
                            val doc = PdfDocument()

                            if (targetHpx <= (pageHpx * 1.15f).roundToInt()) {
                                // Fit cleanly onto 1 crisp A4 page (no trailing 2nd-page sliver)
                                val fitScale = minOf(595f / targetWpx.toFloat(), 842f / targetHpx.toFloat())
                                val offsetX = (595f - (targetWpx * fitScale)) / 2f
                                val pageInfo = PdfDocument.PageInfo.Builder(595, 842, 1).create()
                                val page = doc.startPage(pageInfo)
                                val canvas = page.canvas
                                canvas.save()
                                canvas.translate(offsetX, 0f)
                                canvas.scale(fitScale, fitScale)
                                pdfView.draw(canvas)
                                canvas.restore()
                                doc.finishPage(page)
                            } else {
                                // Genuine multi-page invoice (many line items)
                                val drawScale = 595f / targetWpx.toFloat()
                                val sliceHpx = (842f / drawScale).roundToInt().coerceAtLeast(pageHpx)
                                val pageCount = ceil(targetHpx.toDouble() / sliceHpx.toDouble()).toInt().coerceAtLeast(1)
                                for (p in 0 until pageCount) {
                                    val pageInfo = PdfDocument.PageInfo.Builder(595, 842, p + 1).create()
                                    val page = doc.startPage(pageInfo)
                                    val canvas = page.canvas
                                    canvas.save()
                                    canvas.scale(drawScale, drawScale)
                                    canvas.translate(0f, -(p * sliceHpx).toFloat())
                                    pdfView.draw(canvas)
                                    canvas.restore()
                                    doc.finishPage(page)
                                }
                            }

                            val baos = ByteArrayOutputStream()
                            doc.writeTo(baos)
                            doc.close()
                            cleanupPdfView()

                            val pdfBytes = baos.toByteArray()
                            Thread {
                                try {
                                    val saved = writePdfToStorage(pdfBytes, finalName)
                                    val b64 = Base64.encodeToString(pdfBytes, Base64.NO_WRAP)
                                    val res = JSONObject().apply {
                                        put("ok", true)
                                        put("fileName", finalName)
                                        put("savedPath", saved.first)
                                        put("uri", saved.second)
                                        put("base64", b64)
                                    }
                                    sendCallbackToJs(callbackId, res)
                                } catch (ioErr: Exception) {
                                    val err = JSONObject().apply {
                                        put("ok", false)
                                        put("error", ioErr.message ?: "Failed to save PDF")
                                    }
                                    sendCallbackToJs(callbackId, err)
                                }
                            }.start()
                        } catch (renderErr: Exception) {
                            cleanupPdfView()
                            val err = JSONObject().apply {
                                put("ok", false)
                                put("error", renderErr.message ?: "PDF render failed")
                            }
                            sendCallbackToJs(callbackId, err)
                        }
                    }

                    pdfView.webViewClient = object : WebViewClient() {
                        override fun onPageFinished(v: WebView?, url: String?) {
                            if (!captured.compareAndSet(false, true)) return
                            pdfView.postDelayed({
                                val measureJs = """
                                    (function(){
                                      var el = document.getElementById('invoice-sheet') || document.body;
                                      var r = el.getBoundingClientRect();
                                      var cw = Math.max(794, Math.ceil(Math.max(el.scrollWidth || 0, r.width || 0)));
                                      var ch = Math.max(1123, Math.ceil(Math.max(el.scrollHeight || 0, r.height || 0)));
                                      var iw = window.innerWidth || 794;
                                      return cw + ',' + ch + ',' + iw;
                                    })();
                                """.trimIndent()

                                pdfView.evaluateJavascript(measureJs) { rawResult ->
                                    try {
                                        val clean = rawResult?.trim()?.trim('"') ?: ""
                                        val parts = clean.split(",")
                                        val cssW = parts.getOrNull(0)?.toFloatOrNull()?.coerceAtLeast(794f) ?: 794f
                                        val cssH = parts.getOrNull(1)?.toFloatOrNull()?.coerceAtLeast(1123f) ?: 1123f
                                        val innerW = parts.getOrNull(2)?.toFloatOrNull()?.takeIf { it > 50f } ?: 794f

                                        val viewW = if (pdfView.width > 0) pdfView.width.toFloat() else initWpx.toFloat()
                                        val pxPerCss = (viewW / innerW).coerceIn(0.5f, 4.5f)

                                        val targetWpx = (cssW * pxPerCss).roundToInt().coerceAtLeast(794)
                                        val targetHpx = (cssH * pxPerCss).roundToInt().coerceAtLeast(1123)
                                        val pageHpx = (a4CssH.toFloat() * pxPerCss).roundToInt().coerceAtLeast(1123)

                                        val needsResize = (targetWpx != pdfView.width) || (targetHpx != pdfView.height)
                                        pdfView.layoutParams = FrameLayout.LayoutParams(targetWpx, targetHpx)
                                        pdfView.measure(
                                            View.MeasureSpec.makeMeasureSpec(targetWpx, View.MeasureSpec.EXACTLY),
                                            View.MeasureSpec.makeMeasureSpec(targetHpx, View.MeasureSpec.EXACTLY)
                                        )
                                        pdfView.layout(0, 0, targetWpx, targetHpx)

                                        if (needsResize) {
                                            pdfView.postDelayed({
                                                drawAndSave(targetWpx, targetHpx, pageHpx)
                                            }, 280)
                                        } else {
                                            drawAndSave(targetWpx, targetHpx, pageHpx)
                                        }
                                    } catch (e: Exception) {
                                        cleanupPdfView()
                                        val err = JSONObject().apply {
                                            put("ok", false)
                                            put("error", e.message ?: "PDF measurement failed")
                                        }
                                        sendCallbackToJs(callbackId, err)
                                    }
                                }
                            }, 650)
                        }
                    }

                    pdfView.loadDataWithBaseURL("https://fonts.googleapis.com/", htmlContent, "text/html", "UTF-8", null)
                } catch (e: Exception) {
                    val err = JSONObject().apply {
                        put("ok", false)
                        put("error", e.message ?: "Unable to initialize PDF engine")
                    }
                    sendCallbackToJs(callbackId, err)
                }
            }
        }

        private fun writePdfToStorage(bytes: ByteArray, fileName: String): Pair<String, String> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val relPath = "${Environment.DIRECTORY_DOWNLOADS}/Richman Accounts"
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, fileName)
                    put(MediaStore.Downloads.MIME_TYPE, "application/pdf")
                    put(MediaStore.Downloads.RELATIVE_PATH, relPath)
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val resolver = context.contentResolver
                val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: throw IllegalStateException("MediaStore failed to create download entry")

                resolver.openOutputStream(uri)?.use { out ->
                    out.write(bytes)
                    out.flush()
                } ?: throw IllegalStateException("Unable to open PDF output stream")

                val doneValues = ContentValues().apply {
                    put(MediaStore.Downloads.IS_PENDING, 0)
                }
                resolver.update(uri, doneValues, null, null)
                return Pair("Downloads/Richman Accounts/$fileName", uri.toString())
            } else {
                val dir = File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "Richman Accounts")
                if (!dir.exists()) dir.mkdirs()
                val outFile = File(dir, fileName)
                FileOutputStream(outFile).use { it.write(bytes) }
                return Pair(outFile.absolutePath, Uri.fromFile(outFile).toString())
            }
        }

        @JavascriptInterface
        fun openPdfUri(uriStr: String) {
            runOnUiThread {
                try {
                    val uri = Uri.parse(uriStr)
                    val intent = Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(uri, "application/pdf")
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    context.startActivity(Intent.createChooser(intent, "Open Invoice PDF"))
                } catch (e: Exception) {
                    Toast.makeText(context, "Saved in Downloads/Richman Accounts", Toast.LENGTH_LONG).show()
                }
            }
        }

        @JavascriptInterface
        fun sharePdfUri(uriStr: String, subject: String) {
            runOnUiThread {
                try {
                    val uri = Uri.parse(uriStr)
                    val intent = Intent(Intent.ACTION_SEND).apply {
                        type = "application/pdf"
                        putExtra(Intent.EXTRA_STREAM, uri)
                        putExtra(Intent.EXTRA_SUBJECT, subject)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    context.startActivity(Intent.createChooser(intent, "Share Invoice PDF"))
                } catch (e: Exception) {
                    Toast.makeText(context, "Unable to share PDF directly", Toast.LENGTH_SHORT).show()
                }
            }
        }

        /**
         * Native HTTP POST that properly follows Google Apps Script 302 POST->GET redirects
         * without Android WebView file:// CORS restrictions.
         */
        @JavascriptInterface
        fun nativeHttpPost(targetUrl: String, jsonBody: String, callbackId: String) {
            Thread {
                try {
                    var currentUrl = targetUrl
                    var conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                        requestMethod = "POST"
                        instanceFollowRedirects = false
                        connectTimeout = 25000
                        readTimeout = 40000
                        doOutput = true
                        setRequestProperty("Content-Type", "text/plain; charset=utf-8")
                        setRequestProperty("Accept", "application/json")
                    }

                    conn.outputStream.use { os ->
                        os.write(jsonBody.toByteArray(Charsets.UTF_8))
                        os.flush()
                    }

                    var code = conn.responseCode
                    var hops = 0
                    while (code in listOf(301, 302, 303, 307, 308) && hops < 6) {
                        val loc = conn.getHeaderField("Location") ?: break
                        conn.disconnect()
                        currentUrl = URL(URL(currentUrl), loc).toString()
                        conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                            requestMethod = "GET"
                            instanceFollowRedirects = false
                            connectTimeout = 25000
                            readTimeout = 40000
                            setRequestProperty("Accept", "application/json")
                        }
                        code = conn.responseCode
                        hops++
                    }

                    val stream = if (code in 200..299) conn.inputStream else (conn.errorStream ?: conn.inputStream)
                    val bodyText = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                    conn.disconnect()

                    val res = JSONObject().apply {
                        put("ok", code in 200..299)
                        put("status", code)
                        put("body", bodyText)
                    }
                    sendCallbackToJs(callbackId, res)
                } catch (e: Exception) {
                    val err = JSONObject().apply {
                        put("ok", false)
                        put("status", 0)
                        put("error", e.message ?: "Network error")
                    }
                    sendCallbackToJs(callbackId, err)
                }
            }.start()
        }

        @JavascriptInterface
        fun openExternalUrl(url: String) {
            runOnUiThread {
                try {
                    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                    context.startActivity(intent)
                } catch (e: Exception) {
                    Toast.makeText(context, "Unable to open link", Toast.LENGTH_SHORT).show()
                }
            }
        }

        @JavascriptInterface
        fun getAppVersion(): String = BuildConfig.VERSION_NAME

        @JavascriptInterface
        fun showToast(message: String) {
            runOnUiThread {
                Toast.makeText(context, message, Toast.LENGTH_SHORT).show()
            }
        }
    }
}
