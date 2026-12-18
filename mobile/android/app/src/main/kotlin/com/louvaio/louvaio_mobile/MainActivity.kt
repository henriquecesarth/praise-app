package com.louvaio.louvaio_mobile

import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.ViewGroup
import com.louvaio.louvaio_mobile.audio.RehearsalPackageSafHandler
import com.louvaio.louvaio_mobile.ministryaudio.MinistryAudioChannel
import com.louvaio.louvaio_mobile.pdf.SmartChordPdfHandler
import com.louvaio.louvaio_mobile.push.CommentNotifier
import com.louvaio.louvaio_mobile.vocal.PianoBank
import com.louvaio.louvaio_mobile.vocal.VocalAudioPlayer
import io.flutter.FlutterInjector
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import io.flutter.plugins.webviewflutter.WebViewFlutterAndroidExternalApi
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.Future
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

class MainActivity : FlutterActivity() {

    companion object {
        private const val CHANNEL = "com.louvaio.louvaio_mobile/share_intent"
        private const val READ_TIMEOUT_MS = 15_000L
        private const val MAX_PENDING_SHARES = 8
        private const val AUDIO_CHANNEL = "com.louvaio.mobile/vocal_audio"
        private const val PDF_EXPORT_CHANNEL = "com.louvaio.mobile/pdf_export"
        private const val PUSH_TAP_CHANNEL = "com.louvaio.mobile/push_tap"
    }

    private var pushTapChannel: MethodChannel? = null

    // Keep IO bounded even when a remote provider ignores cancellation.
    private val ioExecutor = boundedExecutor("shared-import-io")
    private val cancellationExecutor = boundedExecutor("shared-import-cancel")
    private val mainHandler = Handler(Looper.getMainLooper())
    private var shareIntentHandler: ShareIntentHandler? = null
    private var methodChannel: MethodChannel? = null
    private val requests = ArrayDeque<ShareRequest>()
    private var initialRequest: ShareRequest? = null
    private var initialConsumed = false
    private var initialResult: MethodChannel.Result? = null
    private var destroyed = false
    private var nextRequestId = 0L
    private var vocalPlayer: VocalAudioPlayer? = null
    private var vocalAudioChannel: MethodChannel? = null
    private var pdfExportChannel: MethodChannel? = null
    private var ministryAudioChannel: MinistryAudioChannel? = null
    private var smartChordPdfHandler: SmartChordPdfHandler? = null
    private var rehearsalPackageSafChannel: MethodChannel? = null
    private var rehearsalPackageSafHandler: RehearsalPackageSafHandler? = null

    private class ShareRequest(
        val initial: Boolean,
        val id: String,
        val read: ShareIntentHandler.ReadOperation,
    ) {
        var future: Future<*>? = null
        var timeout: Runnable? = null
        var complete = false
        var payload: Map<String, Any?>? = null
    }

    private fun boundedExecutor(name: String) = ThreadPoolExecutor(
        1, 1, 0L, TimeUnit.MILLISECONDS, ArrayBlockingQueue(MAX_PENDING_SHARES),
        { runnable -> Thread(runnable, name).apply { isDaemon = true } },
        ThreadPoolExecutor.AbortPolicy(),
    )

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        shareIntentHandler = ShareIntentHandler(applicationContext)
        methodChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL)
        val bank = PianoBank { assetPath ->

            val key = FlutterInjector.instance().flutterLoader().getLookupKeyForAsset("assets/audio/upright-kw/$assetPath")

            try {

                applicationContext.assets.open(key)

            } catch (_: Exception) {

                try {

                    applicationContext.assets.open("flutter_assets/assets/audio/upright-kw/$assetPath")

                } catch (_: Exception) {

                    applicationContext.assets.open(assetPath)

                }

            }

        }

        val player = VocalAudioPlayer(bank, applicationContext)

        vocalPlayer = player



        val vocalChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, AUDIO_CHANNEL)
        vocalAudioChannel = vocalChannel

        vocalChannel.setMethodCallHandler { call, result ->

            when (call.method) {

                "playSequence" -> {

                    val sessionId = call.argument<Number>("sessionId")?.toLong() ?: 1L

                    val notes = call.argument<List<Int>>("notes") ?: emptyList()

                    val durations = call.argument<List<Number>>("durations")?.map { it.toDouble() } ?: emptyList()

                    val bpm = (call.argument<Int>("bpm") ?: 80).coerceIn(40, 300)

                    val metronome = call.argument<Boolean>("metronome") ?: true

                    val volume = call.argument<Number>("volume")?.toDouble()?.takeIf { it.isFinite() }?.toFloat()?.coerceIn(0f, 1f)



                    if (notes.isEmpty() || notes.size != durations.size || notes.any { it != -1 && it !in 24..108 } || durations.any { !it.isFinite() || it <= 0 || it > 16 }) {

                        result.error("INVALID_SEQUENCE", "Invalid vocal exercise sequence", null)

                        return@setMethodCallHandler

                    }

                    player.playSequence(sessionId, notes, durations, bpm, metronome, result, volume)

                }

                "setVolume" -> {

                    val rawVolume = call.argument<Number>("volume")?.toDouble()

                    if (rawVolume == null || !rawVolume.isFinite()) {

                        result.error("INVALID_VOLUME", "Invalid vocal playback volume", null)

                        return@setMethodCallHandler

                    }

                    player.setVolume(rawVolume.toFloat().coerceIn(0f, 1f), result)

                }

                "pause" -> {

                    val sessionId = call.argument<Number>("sessionId")?.toLong() ?: player.currentSessionId

                    player.pause(sessionId, result)

                }

                "resume" -> {

                    val sessionId = call.argument<Number>("sessionId")?.toLong() ?: player.currentSessionId

                    player.resume(sessionId, result)

                }

                "stop" -> {

                    val sessionId = call.argument<Number>("sessionId")?.toLong()

                    player.stop(sessionId, result)

                }

                "position" -> {

                    val sessionId = call.argument<Number>("sessionId")?.toLong()

                    player.getPosition(sessionId, result)

                }

                else -> result.notImplemented()

            }

        }

        val tapChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, PUSH_TAP_CHANNEL)
        pushTapChannel = tapChannel
        tapChannel.setMethodCallHandler { call, result ->
            when (call.method) {
                "takeInitialTap" -> result.success(takePushTap(intent))
                else -> result.notImplemented()
            }
        }

        // Capture cold launch before setIntent() can replace it on a warm launch.
        initialRequest = enqueueShare(intent?.let { Intent(it) }, initial = true)

        methodChannel?.setMethodCallHandler { call, result ->
            when (call.method) {
                "releaseCapturedWebView" -> {
                    val identifier = call.argument<Number>("identifier")?.toLong()
                    if (identifier == null || identifier < 0) {
                        result.error("INVALID_WEBVIEW", "Invalid captured WebView", null)
                    } else {
                        // Supported plugin external API; never change its client,
                        // sandbox, provider, cookies or security configuration.
                        @Suppress("DEPRECATION")
                        val view = WebViewFlutterAndroidExternalApi.getWebView(flutterEngine, identifier)
                        if (view == null) {
                            result.success(false)
                        } else {
                            (view.parent as? ViewGroup)?.removeView(view)
                            view.stopLoading()
                            view.destroy()
                            result.success(true)
                        }
                    }
                }
                "getInitialShare" -> {
                    if (initialConsumed || initialResult != null) {
                        result.success(null)
                    } else {
                        initialResult = result
                        drainCompletedShares()
                    }
                }
                "clearInitialShare" -> {
                    initialConsumed = true
                    initialRequest?.let { request ->
                        cancelRead(request)
                        request.payload = null
                        request.complete = true
                    }
                    initialResult?.success(null)
                    initialResult = null
                    drainCompletedShares()
                    result.success(null)
                }
                else -> result.notImplemented()
            }
        }

        val pdfHandler = SmartChordPdfHandler(this)
        smartChordPdfHandler = pdfHandler
        val pdfChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, PDF_EXPORT_CHANNEL)
        pdfExportChannel = pdfChannel
        pdfChannel.setMethodCallHandler { call, result ->
            when (call.method) {
                "sharePdf" -> {
                    val bytes = call.argument<ByteArray>("bytes")
                    val fileName = call.argument<String>("fileName")
                    val title = call.argument<String>("title")
                    if (bytes == null || !SmartChordPdfHandler.hasValidPdfHeader(bytes)) {
                        result.error("INVALID_PDF", "Arquivo PDF inválido ou vazio.", null)
                        return@setMethodCallHandler
                    }
                    try {
                        val path = pdfHandler.sharePdf(bytes, fileName, title)
                        result.success(mapOf("status" to "shared", "path" to path))
                    } catch (ex: Exception) {
                        result.error("PDF_SHARE_FAILED", ex.message ?: "Erro ao compartilhar PDF.", null)
                    }
                }
                "renderPdfPages" -> {
                    val bytes = call.argument<ByteArray>("bytes")
                    val widthPx = call.argument<Int>("widthPx") ?: 1100
                    if (bytes == null || !SmartChordPdfHandler.hasValidPdfHeader(bytes)) {
                        result.error("INVALID_PDF", "Arquivo PDF inválido ou vazio.", null)
                        return@setMethodCallHandler
                    }
                    Thread {
                        try {
                            val pages = pdfHandler.renderPages(bytes, widthPx)
                            runOnUiThread { result.success(pages) }
                        } catch (ex: Throwable) {
                            runOnUiThread { result.error("PDF_RENDER_FAILED", ex.message ?: "Erro ao desenhar o PDF.", null) }
                        }
                    }.start()
                }
                "printPdf" -> {
                    val bytes = call.argument<ByteArray>("bytes")
                    val jobName = call.argument<String>("jobName")
                    if (bytes == null || !SmartChordPdfHandler.hasValidPdfHeader(bytes)) {
                        result.error("INVALID_PDF", "Arquivo PDF inválido ou vazio.", null)
                        return@setMethodCallHandler
                    }
                    try {
                        val path = pdfHandler.printPdf(bytes, jobName)
                        result.success(mapOf("status" to "printing", "path" to path))
                    } catch (ex: Exception) {
                        result.error("PDF_PRINT_FAILED", ex.message ?: "Erro ao iniciar impressão do PDF.", null)
                    }
                }
                else -> result.notImplemented()
            }
        }

        ministryAudioChannel?.dispose()
        ministryAudioChannel = MinistryAudioChannel(applicationContext, flutterEngine.dartExecutor.binaryMessenger)

        val safHandler = RehearsalPackageSafHandler(this)
        rehearsalPackageSafHandler = safHandler
        val safChannel = MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            RehearsalPackageSafHandler.CHANNEL_NAME,
        )
        rehearsalPackageSafChannel = safChannel
        safHandler.attachChannel(safChannel)
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (rehearsalPackageSafHandler?.handleActivityResult(requestCode, resultCode, data) == true) {
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }

    override fun onStop() {

        vocalPlayer?.stop(null, object : MethodChannel.Result {

            override fun success(result: Any?) {}

            override fun error(errorCode: String, errorMessage: String?, errorDetails: Any?) {}

            override fun notImplemented() {}

        })
        ministryAudioChannel?.onAppStopped()

        super.onStop()

    }



    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        takePushTap(intent)?.let { pushTapChannel?.invokeMethod("onTap", it) }
        enqueueShare(Intent(intent), initial = false)
    }

    /** Read once: the intent stays with the task and must not reopen the schedule later. */
    private fun takePushTap(intent: Intent?): String? {
        if (intent?.action != CommentNotifier.TAP_ACTION) return null
        val fromRecents = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
        val data = intent.getStringExtra(CommentNotifier.TAP_EXTRA)
        intent.removeExtra(CommentNotifier.TAP_EXTRA)
        return if (fromRecents) null else data
    }

    private fun enqueueShare(intent: Intent?, initial: Boolean): ShareRequest? {
        if (destroyed || (!initial && intent?.action != Intent.ACTION_SEND)) return null
        // Bound retained intents/payloads as well as the executor queue.
        if (requests.size >= MAX_PENDING_SHARES) return null
        val request = ShareRequest(initial, (++nextRequestId).toString(), ShareIntentHandler.ReadOperation())
        requests.addLast(request)
        if (!initial) {
            // Dart binds the request to the current session before provider IO.
            methodChannel?.invokeMethod("onShareStarted", mapOf("requestId" to request.id))
        }
        request.timeout = Runnable {
            if (!request.complete) {
                cancelRead(request)
                finishShare(request, mapOf(
                    "type" to "error",
                    "error" to "FILE_READ_TIMEOUT",
                    "errorMessage" to "O aplicativo de origem demorou para responder. Compartilhe o arquivo novamente.",
                ))
            }
        }.also { mainHandler.postDelayed(it, READ_TIMEOUT_MS) }
        try {
            request.future = ioExecutor.submit {
                val payload = try {
                    shareIntentHandler?.processIntent(intent, request.read)
                } catch (_: Exception) {
                    mapOf(
                        "type" to "error",
                        "error" to "FILE_READ_ERROR",
                        "errorMessage" to "Não foi possível ler o conteúdo compartilhado.",
                    )
                }
                mainHandler.post {
                    if (!destroyed && !request.complete) finishShare(request, payload)
                    else discardFiles(request)
                }
            }
        } catch (_: RejectedExecutionException) {
            cancelRead(request)
            finishShare(request, mapOf(
                "type" to "error",
                "error" to "FILE_READ_UNAVAILABLE",
                "errorMessage" to "A leitura do compartilhamento está ocupada. Tente novamente.",
            ))
        }
        return request
    }

    private fun finishShare(request: ShareRequest, payload: Map<String, Any?>?) {
        request.timeout?.let { mainHandler.removeCallbacks(it) }
        request.complete = true
        request.payload = payload?.plus("requestId" to request.id)
        drainCompletedShares()
    }

    private fun drainCompletedShares() {
        while (requests.isNotEmpty() && requests.first().complete) {
            val request = requests.first()
            if (request.initial && !initialConsumed) {
                val result = initialResult ?: return
                initialConsumed = true
                initialResult = null
                initialRequest = null
                result.success(request.payload)
            } else if (!request.initial && request.payload != null) {
                methodChannel?.invokeMethod("onShareReceived", request.payload)
            }
            requests.removeFirst()
        }
    }

    private fun discardFiles(request: ShareRequest) {
        try {
            cancellationExecutor.execute { request.read.discardFiles() }
        } catch (_: RejectedExecutionException) {
            // A cancelled worker also removes its files when provider IO exits.
        }
    }

    private fun cancelRead(request: ShareRequest) {
        request.timeout?.let { mainHandler.removeCallbacks(it) }
        request.read.markCancelled()
        request.future?.cancel(true)
        ioExecutor.purge()
        try {
            // Provider cancellation/close can block too, so keep them off main.
            cancellationExecutor.execute { request.read.cancelResources() }
        } catch (_: RejectedExecutionException) {
            // The worker checks cancellation before/after IO and cleans up.
        }
    }

    override fun onDestroy() {
        destroyed = true
        pushTapChannel?.setMethodCallHandler(null)
        pushTapChannel = null

        vocalAudioChannel?.setMethodCallHandler(null)
        vocalAudioChannel = null
        vocalPlayer?.release()

        vocalPlayer = null
        ministryAudioChannel?.dispose()
        ministryAudioChannel = null
        pdfExportChannel?.setMethodCallHandler(null)
        pdfExportChannel = null
        smartChordPdfHandler = null
        rehearsalPackageSafHandler?.dispose()
        rehearsalPackageSafHandler = null
        rehearsalPackageSafChannel?.setMethodCallHandler(null)
        rehearsalPackageSafChannel = null
        methodChannel?.setMethodCallHandler(null)
        requests.forEach { cancelRead(it) }
        requests.clear()
        initialResult?.success(null)
        initialResult = null
        ioExecutor.shutdownNow()
        cancellationExecutor.shutdown()
        super.onDestroy()
    }
}
