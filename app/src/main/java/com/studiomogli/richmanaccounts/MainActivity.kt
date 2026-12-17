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

    private data class CssPageBox(
        val left: Float,
        val top: Float,
        val width: Float,
        val height: Float,
        val links: List<CssLinkRect>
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
        val js = "(window.__raDispatchNativeCallback || window.__raNativeCallback) && (window.__raDispatchNativeCallback || window.__raNativeCallback)($idQuoted, $payloadQuoted);"
        runOnUiThread {
            webView.evaluateJavascript(js, null)
        }
    }

    private fun parseCssLinks(arr: JSONArray?): List<CssLinkRect> {
        val linkList = mutableListOf<CssLinkRect>()
        if (arr == null) return linkList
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
        return linkList
    }

    private fun parseCssPages(arr: JSONArray?): List<CssPageBox> {
        val pages = mutableListOf<CssPageBox>()
        if (arr == null) return pages
        for (i in 0 until arr.length()) {
            val po = arr.optJSONObject(i) ?: continue
            val w = po.optDouble("width", 0.0).toFloat()
            val h = po.optDouble("height", 0.0).toFloat()
            if (w > 50f && h > 50f) {
                pages.add(
                    CssPageBox(
                        left = po.optDouble("left", 0.0).toFloat(),
                        top = po.optDouble("top", 0.0).toFloat(),
                        width = w,
                        height = h,
                        links = parseCssLinks(po.optJSONArray("links"))
                    )
                )
            }
        }
        return pages
    }

    /**
     * Ensures offscreen PDF HTML always carries critical v1.6.2 split-page & clickable footer CSS
     * even when loaded via loadDataWithBaseURL("https://fonts.googleapis.com/", ...).
     */
    private fun injectGuaranteedPdfCss(htmlContent: String): String {
        val guardStyle = """
            <style id="ra-native-v163-pdf-css">
              html, body { margin: 0 !important; padding: 0 !important; background: #ffffff !important; }
              .ra-page-gap-label, .v162-split-pill { display: none !important; }
              #invoice-sheet.ra-split-dual, #invoice-sheet:has(.ra-pdf-page) { width: 794px !important; padding: 0 !important; margin: 0 !important; background: #ffffff !important; box-shadow: none !important; border: none !important; }
              .ra-pdf-page { width: 794px; min-height: 1123px; box-sizing: border-box; background: #ffffff; position: relative; margin: 0 !important; border: none !important; box-shadow: none !important; padding: 42px 48px 36px 48px; display: flex !important; flex-direction: column !important; overflow: visible; }
              .ra-pdf-page > .inv-bottom { margin-top: auto !important; padding-top: 14px !important; }
              .ra-page-banner { display: flex; justify-content: space-between; align-items: center; padding: 6px 10px; border-radius: 6px; margin-bottom: 14px; font-size: 9.5px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; }
              .ra-page-banner-es { background: #f4f4f5; color: #3f3f46; border: 1px solid #e4e4e7; }
              .ra-page-banner-en { background: #eff6ff; color: #1e3a8a; border: 1px solid #bfdbfe; }
              .v2d-item-sac-tag { display: inline-block; font-size: 9.5px; font-weight: 600; color: #71717a; letter-spacing: 0.03em; margin-top: 2px; }
              .inv-brand-footer { display: block !important; visibility: visible !important; opacity: 1 !important; }
              .v2d-footer-prefix { color: #71717a; font-weight: 500; }
              .v2d-footer-link { color: #1d4ed8 !important; font-weight: 700 !important; text-decoration: underline !important; text-underline-offset: 2px; }
            </style>
        """.trimIndent()
        val headCloseIdx = htmlContent.indexOf("</head>", ignoreCase = true)
        return if (headCloseIdx >= 0) {
            htmlContent.substring(0, headCloseIdx) + "\n" + guardStyle + "\n" + htmlContent.substring(headCloseIdx)
        } else {
            guardStyle + "\n" + htmlContent
        }
    }

    /**
     * Appends real ISO 32000 PDF /Link annotations via an incremental update so hyperlinks
     * (like "Issued via Richman Accounts by Studio Mogli") are clickable on every page
     * in WhatsApp, Google Drive, and mobile PDF viewers.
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

                    // Add slight 4pt tap padding for comfortable mobile PDF viewer taps
                    val pad = 4f
                    val rectStr = String.format(
                        Locale.US,
                        "%.2f %.2f %.2f %.2f",
                        (lnk.llx - pad).coerceIn(0f, 595f),
                        (lnk.lly - pad).coerceIn(0f, 842f),
                        (lnk.urx + pad).coerceIn(0f, 595f),
                        (lnk.ury + pad).coerceIn(0f, 842f)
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
         * Density-safe A4 PDF renderer with exact per-page .ra-pdf-page isolation (v1.6.2):
         * - When explicit .ra-pdf-page containers exist (e.g. 2-Page Split ES + EN), renders each
         *   page cleanly onto its own A4 PDF page with zero cross-page clipping and exact per-page
         *   clickable hyperlink coordinates.
         * - Single-page invoices continue to scale smoothly to crisp A4.
         */
        @SuppressLint("SetJavaScriptEnabled")
        @JavascriptInterface
        fun saveHtmlAsPdf(htmlContent: String, fileName: String, callbackId: String) {
            val safeBase = fileName.replace(Regex("[^a-zA-Z0-9_-]"), "_").ifBlank { "Richman_Invoice" }
            val finalName = if (safeBase.endsWith(".pdf", ignoreCase = true)) safeBase else "$safeBase.pdf"
            val preparedHtml = injectGuaranteedPdfCss(htmlContent)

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

                    val measureJs = """
                        (function(){
                          var el = document.getElementById('invoice-sheet') || document.body;
                          if (el && el.querySelector && el.querySelector('.ra-pdf-page, .invoice-page')) {
                            el.classList.add('ra-split-dual');
                            el.style.padding = '0';
                            el.style.margin = '0';
                            el.style.border = 'none';
                            el.style.boxShadow = 'none';
                            el.style.width = '794px';
                          }
                          var r = el.getBoundingClientRect();
                          var docH = document.documentElement ? (document.documentElement.scrollHeight || 0) : 0;
                          var cw = Math.max(794, Math.ceil(Math.max(el.scrollWidth || 0, r.width || 0)));
                          var ch = Math.max(1123, Math.ceil(Math.max((el.scrollHeight || 0) + Math.max(0, r.top || 0), r.bottom || 0, docH)));
                          var iw = window.innerWidth || 794;
                          function collectLinks(container, baseLeft, baseTop) {
                            var out = [];
                            var anchors = container.querySelectorAll('a[href]');
                            for (var i = 0; i < anchors.length; i++) {
                              var a = anchors[i];
                              var href = a.getAttribute('href') || '';
                              if (href.indexOf('http') !== 0 && href.indexOf('mailto:') !== 0) continue;
                              var ar = a.getBoundingClientRect();
                              if (ar.width > 2 && ar.height > 2) {
                                out.push({
                                  url: href,
                                  left: ar.left - baseLeft,
                                  top: ar.top - baseTop,
                                  right: ar.right - baseLeft,
                                  bottom: ar.bottom - baseTop
                                });
                              }
                            }
                            return out;
                          }
                          var links = collectLinks(el, r.left, r.top);
                          var pages = [];
                          var pageNodes = el.querySelectorAll('.ra-pdf-page, .invoice-page');
                          for (var p = 0; p < pageNodes.length; p++) {
                            var pn = pageNodes[p];
                            var pr = pn.getBoundingClientRect();
                            if (pr.width > 50 && pr.height > 50) {
                              pages.push({
                                left: pr.left,
                                top: pr.top,
                                width: Math.ceil(Math.max(pn.scrollWidth || 0, pr.width)),
                                height: Math.ceil(Math.max(pn.scrollHeight || 0, pr.height)),
                                links: collectLinks(pn, pr.left, pr.top)
                              });
                            }
                          }
                          return JSON.stringify({ cw: cw, ch: ch, iw: iw, links: links, pages: pages });
                        })();
                    """.trimIndent()

                    fun drawAndSave(
                        targetWpx: Int,
                        targetHpx: Int,
                        pageHpx: Int,
                        pxPerCss: Float,
                        cssLinks: List<CssLinkRect>,
                        cssPages: List<CssPageBox>
                    ) {
                        try {
                            pdfView.scrollTo(0, 0)
                            val doc = PdfDocument()
                            val pdfLinks = mutableListOf<PdfLinkAnnot>()
                            var pdfPageNum = 0

                            if (cssPages.isNotEmpty()) {
                                // Exact per-container A4 rendering (e.g. Page 1 ES + Page 2 EN Reference Copy)
                                for (pg in cssPages) {
                                    val pgLeftPx = (pg.left * pxPerCss)
                                    val pgTopPx = (pg.top * pxPerCss)
                                    val pgWpx = (pg.width * pxPerCss).coerceAtLeast(1f)
                                    val pgHpx = (pg.height * pxPerCss).coerceAtLeast(1f)

                                    if (pgHpx <= pageHpx * 1.18f) {
                                        val fitScale = minOf(595f / pgWpx, 842f / pgHpx)
                                        val offsetX = (595f - (pgWpx * fitScale)) / 2f
                                        val pageInfo = PdfDocument.PageInfo.Builder(595, 842, pdfPageNum + 1).create()
                                        val page = doc.startPage(pageInfo)
                                        val canvas = page.canvas
                                        canvas.save()
                                        canvas.translate(offsetX, 0f)
                                        canvas.scale(fitScale, fitScale)
                                        canvas.clipRect(0f, 0f, pgWpx, pgHpx)
                                        canvas.translate(-pgLeftPx, -pgTopPx)
                                        pdfView.draw(canvas)
                                        canvas.restore()
                                        doc.finishPage(page)

                                        for (lnk in pg.links) {
                                            val x1 = offsetX + (lnk.left * pxPerCss * fitScale)
                                            val x2 = offsetX + (lnk.right * pxPerCss * fitScale)
                                            val yTop = lnk.top * pxPerCss * fitScale
                                            val yBot = lnk.bottom * pxPerCss * fitScale
                                            val lly = 842f - yBot
                                            val ury = 842f - yTop
                                            if (x2 > x1 && ury > lly) {
                                                pdfLinks.add(PdfLinkAnnot(pdfPageNum, lnk.url, x1, lly, x2, ury))
                                            }
                                        }
                                        pdfPageNum++
                                    } else {
                                        // Long single-language section: slice cleanly without ever mixing with next language
                                        val drawScale = 595f / pgWpx
                                        val sliceHpx = (842f / drawScale).coerceAtLeast(pageHpx.toFloat())
                                        val subPages = ceil((pgHpx / sliceHpx).toDouble()).toInt().coerceAtLeast(1)
                                        val baseIdx = pdfPageNum

                                        for (sp in 0 until subPages) {
                                            val sliceTop = sp * sliceHpx
                                            val sliceAvailH = minOf(sliceHpx, pgHpx - sliceTop).coerceAtLeast(1f)
                                            val pageInfo = PdfDocument.PageInfo.Builder(595, 842, pdfPageNum + 1).create()
                                            val page = doc.startPage(pageInfo)
                                            val canvas = page.canvas
                                            canvas.save()
                                            canvas.scale(drawScale, drawScale)
                                            canvas.clipRect(0f, 0f, pgWpx, sliceAvailH)
                                            canvas.translate(-pgLeftPx, -(pgTopPx + sliceTop))
                                            pdfView.draw(canvas)
                                            canvas.restore()
                                            doc.finishPage(page)
                                            pdfPageNum++
                                        }

                                        for (lnk in pg.links) {
                                            val topPx = lnk.top * pxPerCss
                                            val botPx = lnk.bottom * pxPerCss
                                            val subIdx = (topPx / sliceHpx).toInt().coerceIn(0, subPages - 1)
                                            val localTopPt = (topPx - (subIdx * sliceHpx)) * drawScale
                                            val localBotPt = (botPx - (subIdx * sliceHpx)) * drawScale
                                            val x1 = lnk.left * pxPerCss * drawScale
                                            val x2 = lnk.right * pxPerCss * drawScale
                                            val lly = 842f - localBotPt
                                            val ury = 842f - localTopPt
                                            if (x2 > x1 && ury > lly) {
                                                pdfLinks.add(PdfLinkAnnot(baseIdx + subIdx, lnk.url, x1, lly, x2, ury))
                                            }
                                        }
                                    }
                                }
                            } else if (targetHpx <= (pageHpx * 1.15f).roundToInt()) {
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
                                        val initialLinks = parseCssLinks(obj.optJSONArray("links"))
                                        val initialPages = parseCssPages(obj.optJSONArray("pages"))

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
                                            // Re-measure both page boxes & link bounding boxes AFTER resize
                                            pdfView.postDelayed({
                                                pdfView.evaluateJavascript(measureJs) { postRaw ->
                                                    var finalLinks = initialLinks
                                                    var finalPages = initialPages
                                                    try {
                                                        val postUnquoted = if (postRaw != null && postRaw.startsWith("\"")) {
                                                            JSONObject("{\"v\":$postRaw}").getString("v")
                                                        } else {
                                                            postRaw ?: "{}"
                                                        }
                                                        val postObj = JSONObject(postUnquoted)
                                                        finalLinks = parseCssLinks(postObj.optJSONArray("links"))
                                                        finalPages = parseCssPages(postObj.optJSONArray("pages"))
                                                    } catch (_: Exception) {}
                                                    drawAndSave(targetWpx, targetHpx, pageHpx, pxPerCss, finalLinks, finalPages)
                                                }
                                            }, 320)
                                        } else {
                                            drawAndSave(targetWpx, targetHpx, pageHpx, pxPerCss, initialLinks, initialPages)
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

                    pdfView.loadDataWithBaseURL("https://fonts.googleapis.com/", preparedHtml, "text/html", "UTF-8", null)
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
        fun saveTextFile(content: String, fileName: String, mimeType: String, callbackId: String) {
            val cleanBase = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "Richman_ITR_Export.csv" }
            val safeMime = mimeType.ifBlank { "text/csv" }
            Thread {
                try {
                    val bytes = content.toByteArray(Charsets.UTF_8)
                    val saved = writeGenericFileToStorage(bytes, cleanBase, safeMime)
                    val res = JSONObject().apply {
                        put("ok", true)
                        put("fileName", cleanBase)
                        put("savedPath", saved.first)
                        put("uri", saved.second)
                    }
                    sendCallbackToJs(callbackId, res)
                } catch (e: Exception) {
                    val err = JSONObject().apply {
                        put("ok", false)
                        put("error", e.message ?: "Failed to save file")
                    }
                    sendCallbackToJs(callbackId, err)
                }
            }.start()
        }

        private fun writeGenericFileToStorage(bytes: ByteArray, fileName: String, mimeType: String): Pair<String, String> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val relPath = "${Environment.DIRECTORY_DOWNLOADS}/Richman Accounts"
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, fileName)
                    put(MediaStore.Downloads.MIME_TYPE, mimeType)
                    put(MediaStore.Downloads.RELATIVE_PATH, relPath)
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val resolver = context.contentResolver
                val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: throw IllegalStateException("MediaStore failed to create download entry")

                resolver.openOutputStream(uri)?.use { out ->
                    out.write(bytes)
                    out.flush()
                } ?: throw IllegalStateException("Unable to open output stream")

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
        fun shareFileUri(uriStr: String, mimeType: String, subject: String) {
            runOnUiThread {
                try {
                    val uri = Uri.parse(uriStr)
                    val intent = Intent(Intent.ACTION_SEND).apply {
                        type = mimeType.ifBlank { "*/*" }
                        putExtra(Intent.EXTRA_STREAM, uri)
                        putExtra(Intent.EXTRA_SUBJECT, subject)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    context.startActivity(Intent.createChooser(intent, "Share File"))
                } catch (e: Exception) {
                    Toast.makeText(context, "Saved in Downloads/Richman Accounts", Toast.LENGTH_SHORT).show()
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
