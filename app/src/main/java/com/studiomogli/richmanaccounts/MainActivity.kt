package com.studiomogli.richmanaccounts

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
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
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.ceil
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity() {

    private lateinit var rootContainer: FrameLayout
    private lateinit var webView: WebView
    private lateinit var filePicker: RichmanFilePicker

    private data class CssLinkRect(
        val url: String,
        val left: Float,
        val top: Float,
        val right: Float,
        val bottom: Float
    )

    private data class PdfLinkAnnot(
        val pageIndex: Int,
        val url: String,
        val llx: Float,
        val lly: Float,
        val urx: Float,
        val ury: Float
    )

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

    /**
     * Appends real ISO 32000 PDF /Link annotations via an incremental update so hyperlinks
     * (like "Richman Accounts by Studio Mogli") are clickable in WhatsApp, Drive, and PDF viewers.
     * Falls back safely to the original PDF bytes if anything unexpected occurs.
     */
    private fun appendLinkAnnotationsToPdf(originalPdf: ByteArray, links: List<PdfLinkAnnot>): ByteArray {
        if (links.isEmpty()) return originalPdf
        return try {
            val pdfStr = String(originalPdf, Charsets.ISO_8859_1)

            val startXrefMatch = Regex("startxref\\s+(\\d+)\\s+%%EOF").findAll(pdfStr).lastOrNull()
                ?: return originalPdf
            val prevXrefOffset = startXrefMatch.groupValues[1].toLong()

            val trailerIdx = pdfStr.lastIndexOf("trailer")
            if (trailerIdx < 0) return originalPdf
            val trailerTail = pdfStr.substring(trailerIdx)

            val sizeVal = Regex("/Size\\s+(\\d+)").find(trailerTail)?.groupValues?.get(1)?.toIntOrNull()
                ?: return originalPdf
            val rootObj = Regex("/Root\\s+(\\d+)\\s+0\\s+R").find(trailerTail)?.groupValues?.get(1)?.toIntOrNull()
                ?: return originalPdf

            // Locate all /Type /Page objects in document order (excluding /Type /Pages)
            val objRegex = Regex("(\\d+)\\s+0\\s+obj\\b(.*?)endobj", setOf(RegexOption.DOT_MATCHES_ALL))
            val pageObjs = mutableListOf<Pair<Int, String>>()
            for (m in objRegex.findAll(pdfStr)) {
                val objNum = m.groupValues[1].toIntOrNull() ?: continue
                val body = m.groupValues[2]
                if (Regex("/Type\\s*/Page\\b(?!s)").containsMatchIn(body)) {
                    pageObjs.add(Pair(objNum, body))
                }
            }
            if (pageObjs.isEmpty()) return originalPdf

            val byPage = links.groupBy { it.pageIndex }
            val out = ByteArrayOutputStream()
            out.write(originalPdf)
            if (originalPdf.isNotEmpty() && originalPdf.last() != '\n'.code.toByte()) {
                out.write('\n'.code)
            }

            var nextObj = sizeVal
            val xrefEntries = mutableListOf<Pair<Int, Long>>()

            fun writeAscii(s: String) {
                out.write(s.toByteArray(Charsets.ISO_8859_1))
            }

            fun escapePdfString(u: String): String {
                return u.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            }

            for ((pageIdx, pageLinks) in byPage) {
                if (pageIdx < 0 || pageIdx >= pageObjs.size) continue
                val (pageObjNum, origBody) = pageObjs[pageIdx]
                val annotRefs = mutableListOf<String>()

                for (lnk in pageLinks) {
                    val annotObjNum = nextObj++
                    val offset = out.size().toLong()
                    xrefEntries.add(Pair(annotObjNum, offset))

                    val rectStr = String.format(
                        Locale.US,
                        "%.2f %.2f %.2f %.2f",
                        lnk.llx.coerceIn(0f, 595f),
                        lnk.lly.coerceIn(0f, 842f),
                        lnk.urx.coerceIn(0f, 595f),
                        lnk.ury.coerceIn(0f, 842f)
                    )
                    val safeUrl = escapePdfString(lnk.url)
                    writeAscii(
                        "$annotObjNum 0 obj\n" +
                            "<< /Type /Annot /Subtype /Link /Rect [$rectStr] /Border [0 0 0] " +
                            "/A << /Type /Action /S /URI /URI ($safeUrl) >> >>\n" +
                            "endobj\n"
                    )
                    annotRefs.add("$annotObjNum 0 R")
                }

                if (annotRefs.isEmpty()) continue

                val trimmedBody = origBody.trim()
                val closeIdx = trimmedBody.lastIndexOf(">>")
                if (closeIdx < 0) continue

                val updatedBody = if (trimmedBody.contains("/Annots")) {
                    trimmedBody.replaceFirst(
                        Regex("/Annots\\s*\\[(.*?)]", setOf(RegexOption.DOT_MATCHES_ALL)),
                        "/Annots [$1 ${annotRefs.joinToString(" ")}]"
                    )
                } else {
                    trimmedBody.substring(0, closeIdx) +
                        " /Annots [${annotRefs.joinToString(" ")}] " +
                        trimmedBody.substring(closeIdx)
                }

                val pageOffset = out.size().toLong()
                xrefEntries.add(Pair(pageObjNum, pageOffset))
                writeAscii("$pageObjNum 0 obj\n$updatedBody\nendobj\n")
            }

            if (xrefEntries.isEmpty()) return originalPdf

            val newXrefOffset = out.size().toLong()
            writeAscii("xref\n")
            for ((objNum, offset) in xrefEntries.sortedBy { it.first }) {
                writeAscii("$objNum 1\n")
                writeAscii(String.format(Locale.US, "%010d 00000 n \n", offset))
            }
            writeAscii(
                "trailer\n" +
                    "<< /Size $nextObj /Root $rootObj 0 R /Prev $prevXrefOffset >>\n" +
                    "startxref\n" +
                    "$newXrefOffset\n" +
                    "%%EOF\n"
            )
            out.toByteArray()
        } catch (_: Exception) {
            originalPdf
        }
    }

    inner class RichmanBridge(
        private val context: Context,
        private val view: WebView
    ) {

        @JavascriptInterface
        fun copyToClipboard(text: String): Boolean {
            return try {
                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                val clip = ClipData.newPlainText("Richman Accounts", text)
                cm.setPrimaryClip(clip)
                true
            } catch (_: Exception) {
                false
            }
        }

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
         * Density-safe A4 PDF renderer with clickable hyperlink support:
         * Measures actual CSS-to-physical pixel ratio on the current phone AND collects
         * bounding boxes for all <a href="http..."> links to embed real PDF URI annotations.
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
                    val initScalePct = 150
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

                    fun drawAndSave(
                        targetWpx: Int,
                        targetHpx: Int,
                        pageHpx: Int,
                        pxPerCss: Float,
                        cssLinks: List<CssLinkRect>
                    ) {
                        try {
                            pdfView.scrollTo(0, 0)
                            val doc = PdfDocument()
                            val pdfLinks = mutableListOf<PdfLinkAnnot>()

                            if (targetHpx <= (pageHpx * 1.15f).roundToInt()) {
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

                                for (lnk in cssLinks) {
                                    val x1 = offsetX + (lnk.left * pxPerCss * fitScale)
                                    val x2 = offsetX + (lnk.right * pxPerCss * fitScale)
                                    val yTop = lnk.top * pxPerCss * fitScale
                                    val yBot = lnk.bottom * pxPerCss * fitScale
                                    val lly = 842f - yBot
                                    val ury = 842f - yTop
                                    if (x2 > x1 && ury > lly) {
                                        pdfLinks.add(PdfLinkAnnot(0, lnk.url, x1, lly, x2, ury))
                                    }
                                }
                            } else {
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

                                for (lnk in cssLinks) {
                                    val topPx = lnk.top * pxPerCss
                                    val botPx = lnk.bottom * pxPerCss
                                    val pIdx = (topPx / sliceHpx.toFloat()).toInt().coerceIn(0, pageCount - 1)
                                    val localTopPt = (topPx - (pIdx * sliceHpx)) * drawScale
                                    val localBotPt = (botPx - (pIdx * sliceHpx)) * drawScale
                                    val x1 = lnk.left * pxPerCss * drawScale
                                    val x2 = lnk.right * pxPerCss * drawScale
                                    val lly = 842f - localBotPt
                                    val ury = 842f - localTopPt
                                    if (x2 > x1 && ury > lly) {
                                        pdfLinks.add(PdfLinkAnnot(pIdx, lnk.url, x1, lly, x2, ury))
                                    }
                                }
                            }

                            val baos = ByteArrayOutputStream()
                            doc.writeTo(baos)
                            doc.close()
                            cleanupPdfView()

                            val finalPdfBytes = appendLinkAnnotationsToPdf(baos.toByteArray(), pdfLinks)
                            Thread {
                                try {
                                    val saved = writePdfToStorage(finalPdfBytes, finalName)
                                    val b64 = Base64.encodeToString(finalPdfBytes, Base64.NO_WRAP)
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
                                      var links = [];
                                      var anchors = el.querySelectorAll('a[href]');
                                      for (var i = 0; i < anchors.length; i++) {
                                        var a = anchors[i];
                                        var href = a.getAttribute('href') || '';
                                        if (href.indexOf('http') !== 0 && href.indexOf('mailto:') !== 0) continue;
                                        var ar = a.getBoundingClientRect();
                                        if (ar.width > 2 && ar.height > 2) {
                                          links.push({
                                            url: href,
                                            left: ar.left - r.left,
                                            top: ar.top - r.top,
                                            right: ar.right - r.left,
                                            bottom: ar.bottom - r.top
                                          });
                                        }
                                      }
                                      return JSON.stringify({ cw: cw, ch: ch, iw: iw, links: links });
                                    })();
                                """.trimIndent()

                                pdfView.evaluateJavascript(measureJs) { rawResult ->
                                    try {
                                        val unquoted = if (rawResult != null && rawResult.startsWith("\"")) {
                                            JSONObject("{\"v\":$rawResult}").getString("v")
                                        } else {
                                            rawResult ?: "{}"
                                        }
                                        val obj = JSONObject(unquoted)
                                        val cssW = obj.optDouble("cw", 794.0).toFloat().coerceAtLeast(794f)
                                        val cssH = obj.optDouble("ch", 1123.0).toFloat().coerceAtLeast(1123f)
                                        val innerW = obj.optDouble("iw", 794.0).toFloat().takeIf { it > 50f } ?: 794f

                                        val linkList = mutableListOf<CssLinkRect>()
                                        val arr: JSONArray? = obj.optJSONArray("links")
                                        if (arr != null) {
                                            for (i in 0 until arr.length()) {
                                                val lo = arr.optJSONObject(i) ?: continue
                                                val u = lo.optString("url", "")
                                                if (u.isNotBlank()) {
                                                    linkList.add(
                                                        CssLinkRect(
                                                            url = u,
                                                            left = lo.optDouble("left", 0.0).toFloat(),
                                                            top = lo.optDouble("top", 0.0).toFloat(),
                                                            right = lo.optDouble("right", 0.0).toFloat(),
                                                            bottom = lo.optDouble("bottom", 0.0).toFloat()
                                                        )
                                                    )
                                                }
                                            }
                                        }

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
                                                drawAndSave(targetWpx, targetHpx, pageHpx, pxPerCss, linkList)
                                            }, 280)
                                        } else {
                                            drawAndSave(targetWpx, targetHpx, pageHpx, pxPerCss, linkList)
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
