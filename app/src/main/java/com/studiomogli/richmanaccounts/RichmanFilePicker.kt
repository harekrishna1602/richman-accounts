package com.studiomogli.richmanaccounts

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity

/**
 * Enables <input type="file"> inside Android WebView so users can attach
 * e-FIRA PDFs and Expense receipts directly from phone storage.
 */
class RichmanFilePicker(activity: AppCompatActivity) {

    private var pendingCallback: ValueCallback<Array<Uri>>? = null

    private val launcher: ActivityResultLauncher<Intent> =
        activity.registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = pendingCallback
            pendingCallback = null
            if (callback == null) return@registerForActivityResult

            if (result.resultCode == Activity.RESULT_OK) {
                val data = result.data
                val singleUri = data?.data
                val clipData = data?.clipData
                val uris: Array<Uri>? = when {
                    singleUri != null -> arrayOf(singleUri)
                    clipData != null && clipData.itemCount > 0 -> {
                        Array(clipData.itemCount) { i -> clipData.getItemAt(i).uri }
                    }
                    else -> null
                }
                callback.onReceiveValue(uris)
            } else {
                callback.onReceiveValue(null)
            }
        }

    fun createWebChromeClient(): WebChromeClient {
        return object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                pendingCallback?.onReceiveValue(null)
                pendingCallback = filePathCallback

                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    putExtra(
                        Intent.EXTRA_MIME_TYPES,
                        arrayOf("application/pdf", "image/*")
                    )
                }

                return try {
                    launcher.launch(Intent.createChooser(intent, "Select e-FIRA PDF or Receipt"))
                    true
                } catch (e: Exception) {
                    pendingCallback?.onReceiveValue(null)
                    pendingCallback = null
                    false
                }
            }
        }
    }
}
