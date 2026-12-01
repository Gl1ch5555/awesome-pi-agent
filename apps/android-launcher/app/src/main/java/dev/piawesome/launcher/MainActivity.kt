package dev.piawesome.launcher

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.DocumentsContract
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class MainActivity : Activity() {

    companion object {
        private const val TERMUX_PACKAGE = "com.termux"
        private const val TERMUX_RUN_SERVICE = "com.termux.app.RunCommandService"
        private const val TERMUX_PERMISSION = "com.termux.permission.RUN_COMMAND"
        private const val TERMUX_GITHUB_URL = "https://github.com/termux/termux-app/releases/latest"
        private const val TERMUX_FDROID_URL = "https://f-droid.org/en/packages/com.termux/"

        private const val WEB_PORT = 38472
        private const val WEB_BASE_URL = "http://127.0.0.1:$WEB_PORT"
        private const val WEB_HEALTH_URL = "$WEB_BASE_URL/api/state"

        private const val REQ_TERMUX_PERMISSION = 1001
        private const val REQ_FILE_CHOOSER = 1002
        private const val REQ_AUDIO_PERMISSION = 1003
        private const val REQ_FOLDER_PICKER = 1004

        private const val SETUP_CMD =
            "mkdir -p ~/.termux && grep -q '^allow-external-apps' ~/.termux/termux.properties 2>/dev/null || echo 'allow-external-apps = true' >> ~/.termux/termux.properties && termux-reload-settings"

        private const val ONE_TAP_LAUNCH_CMD =
            "export PATH=\"\$PREFIX/bin:\$HOME/.local/bin:\$PATH\"; mkdir -p ~/.termux ~/.pi-awesome/logs; grep -q '^allow-external-apps' ~/.termux/termux.properties 2>/dev/null || echo 'allow-external-apps = true' >> ~/.termux/termux.properties; command -v termux-reload-settings >/dev/null 2>&1 && termux-reload-settings || true; [ -d \"\$HOME/storage\" ] || { command -v termux-setup-storage >/dev/null 2>&1 && termux-setup-storage </dev/null >/dev/null 2>&1 || true; }; command -v node >/dev/null 2>&1 || { pkg update -y && pkg install -y nodejs curl tar; }; command -v pi-awesome >/dev/null 2>&1 || [ -x \"\$PREFIX/bin/pi-awesome\" ] || curl -fsSL https://raw.githubusercontent.com/Gl1ch5555/awesome-pi-agent/main/install.sh | bash; PI_BIN=\"\$(command -v pi-awesome 2>/dev/null || echo \"\$PREFIX/bin/pi-awesome\")\"; curl -fsS http://127.0.0.1:$WEB_PORT/api/state >/dev/null 2>&1 || nohup \"\$PI_BIN\" --web-only --web-port $WEB_PORT >> ~/.pi-awesome/logs/web.log 2>&1 </dev/null & echo 'Pi Awesome запущен! Вернитесь в приложение Pi Awesome.'"
    }

    private val handler = Handler(Looper.getMainLooper())
    private val executor = Executors.newSingleThreadExecutor()
    private val isDestroyedFlag = AtomicBoolean(false)
    private val isPolling = AtomicBoolean(false)

    private lateinit var rootLayout: FrameLayout
    private lateinit var webView: WebView
    private lateinit var overlayView: LinearLayout
    private lateinit var spinner: ProgressBar
    private lateinit var statusText: TextView
    private lateinit var subText: TextView
    private lateinit var actionCard: LinearLayout
    private lateinit var detailText: TextView
    private lateinit var primaryBtn: Button
    private lateinit var secondaryBtn: Button
    private lateinit var tertiaryBtn: Button

    private var awaitingExternalReturn = false
    private var permissionRequestedOnce = false
    private var webViewLoaded = false
    private var bootStartedAtMs = 0L

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        buildUi()
        startBootstrapFlow()
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        if (!webViewLoaded) {
            startBootstrapFlow()
        }
    }

    override fun onResume() {
        super.onResume()
        if (awaitingExternalReturn) {
            awaitingExternalReturn = false
            startBootstrapFlow()
        }
    }

    override fun onDestroy() {
        isDestroyedFlag.set(true)
        isPolling.set(false)
        handler.removeCallbacksAndMessages(null)
        executor.shutdownNow()
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        pendingWebPermissionRequest = null
        if (::webView.isInitialized) {
            webView.stopLoading()
            webView.destroy()
        }
        super.onDestroy()
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.visibility == View.VISIBLE && webView.canGoBack()) {
            webView.goBack()
            return
        }
        super.onBackPressed()
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun buildUi() {
        rootLayout = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#18181b"))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        webView = WebView(this).apply {
            visibility = View.GONE
            setBackgroundColor(Color.parseColor("#18181b"))
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                allowFileAccess = true
                allowContentAccess = true
                mediaPlaybackRequiresUserGesture = false
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
                mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            }
            addJavascriptInterface(AndroidBridge(), "PiAndroidBridge")
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val url = request?.url?.toString() ?: return false
                    if (url.startsWith("http://127.0.0.1:$WEB_PORT") ||
                        url.startsWith("http://localhost:$WEB_PORT")
                    ) {
                        return false
                    }
                    openExternalUrl(url)
                    return true
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    if (url != null && url.startsWith(WEB_BASE_URL)) {
                        webViewLoaded = true
                        isPolling.set(false)
                        overlayView.visibility = View.GONE
                        webView.visibility = View.VISIBLE
                    }
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?
                ) {
                    super.onReceivedError(view, request, error)
                    if (request?.isForMainFrame == true) {
                        webViewLoaded = false
                        webView.visibility = View.GONE
                        overlayView.visibility = View.VISIBLE
                        startBootstrapFlow()
                    }
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    webView: WebView?,
                    callback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    filePathCallback?.onReceiveValue(null)
                    filePathCallback = callback
                    return try {
                        val intent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "*/*"
                        }
                        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                        @Suppress("DEPRECATION")
                        startActivityForResult(intent, REQ_FILE_CHOOSER)
                        true
                    } catch (_: Exception) {
                        filePathCallback = null
                        false
                    }
                }

                override fun onPermissionRequest(request: PermissionRequest?) {
                    if (request == null) return
                    val origin = request.origin?.toString().orEmpty()
                    if (!origin.startsWith("http://127.0.0.1") && !origin.startsWith("http://localhost")) {
                        request.deny()
                        return
                    }
                    val needsAudio = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                    if (needsAudio && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                        pendingWebPermissionRequest = request
                        requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQ_AUDIO_PERMISSION)
                        return
                    }
                    request.grant(request.resources)
                }
            }
        }
        rootLayout.addView(webView)

        overlayView = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#18181b"))
            setPadding(dp(24), dp(24), dp(24), dp(24))
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }

        val logo = TextView(this).apply {
            text = "π"
            textSize = 38f
            typeface = Typeface.MONOSPACE
            setTextColor(Color.parseColor("#e4e4e7"))
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, dp(20))
        }
        overlayView.addView(logo)

        spinner = ProgressBar(this).apply {
            isIndeterminate = true
            indeterminateTintList = ColorStateList.valueOf(Color.parseColor("#a1a1aa"))
            layoutParams = LinearLayout.LayoutParams(dp(32), dp(32)).apply {
                bottomMargin = dp(16)
            }
        }
        overlayView.addView(spinner)

        statusText = TextView(this).apply {
            text = "Запуск Pi Awesome..."
            textSize = 16f
            setTextColor(Color.parseColor("#e4e4e7"))
            gravity = Gravity.CENTER
        }
        overlayView.addView(statusText)

        subText = TextView(this).apply {
            text = "Проверка Termux..."
            textSize = 12.5f
            setTextColor(Color.parseColor("#71717a"))
            gravity = Gravity.CENTER
            setPadding(0, dp(6), 0, dp(20))
        }
        overlayView.addView(subText)

        actionCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            setPadding(dp(16), dp(16), dp(16), dp(16))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#1f1f23"))
                setStroke(dp(1), Color.parseColor("#27272a"))
                cornerRadius = dp(10).toFloat()
            }
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(8)
            }
        }

        detailText = TextView(this).apply {
            textSize = 13f
            setTextColor(Color.parseColor("#d4d4d8"))
            setPadding(0, 0, 0, dp(14))
        }
        actionCard.addView(detailText)

        primaryBtn = makeButton("Продолжить", "#3f3f46") {}
        primaryBtn.layoutParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply {
            bottomMargin = dp(8)
        }
        actionCard.addView(primaryBtn)

        val secondaryRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }

        secondaryBtn = makeButton("Повторить", "#27272a", weight = 1f) {}
        secondaryRow.addView(secondaryBtn)

        tertiaryBtn = makeButton("Проверить", "#27272a", weight = 1f) {}.apply {
            (layoutParams as LinearLayout.LayoutParams).leftMargin = dp(8)
        }
        secondaryRow.addView(tertiaryBtn)

        actionCard.addView(secondaryRow)
        overlayView.addView(actionCard)

        rootLayout.addView(overlayView)
        setContentView(rootLayout)
    }

    private fun makeButton(
        label: String,
        bgHex: String,
        weight: Float = 0f,
        onClick: () -> Unit
    ): Button {
        return Button(this).apply {
            text = label
            isAllCaps = false
            setSingleLine(true)
            textSize = 13f
            setTextColor(Color.parseColor("#e4e4e7"))
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = GradientDrawable().apply {
                setColor(Color.parseColor(bgHex))
                setStroke(dp(1), Color.parseColor("#3f3f46"))
                cornerRadius = dp(8).toFloat()
            }
            layoutParams = if (weight > 0f) {
                LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, weight)
            } else {
                LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                )
            }
            setOnClickListener { onClick() }
        }
    }

    private fun startBootstrapFlow() {
        if (isDestroyedFlag.get()) return
        isPolling.set(false)
        handler.removeCallbacksAndMessages(null)

        overlayView.visibility = View.VISIBLE
        webView.visibility = View.GONE
        spinner.visibility = View.VISIBLE
        actionCard.visibility = View.GONE
        statusText.text = "Запуск Pi Awesome..."
        subText.text = "Проверка локального сервера..."

        executor.execute {
            if (isDestroyedFlag.get()) return@execute
            if (isServerHealthy()) {
                handler.post { loadWebUi() }
                return@execute
            }

            handler.post {
                if (!isTermuxInstalled()) {
                    showTermuxMissingCard()
                    return@post
                }

                if (checkSelfPermission(TERMUX_PERMISSION) == PackageManager.PERMISSION_GRANTED) {
                    ensureServerRunningAndOpen()
                    return@post
                }

                if (!permissionRequestedOnce) {
                    permissionRequestedOnce = true
                    statusText.text = "Выдайте доступ к Termux"
                    subText.text = "Разрешите запуск агента в фоне"
                    requestPermissions(arrayOf(TERMUX_PERMISSION), REQ_TERMUX_PERMISSION)
                } else {
                    showPermissionDeniedCard()
                }
            }
        }
    }

    private fun isTermuxInstalled(): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getPackageInfo(TERMUX_PACKAGE, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                packageManager.getPackageInfo(TERMUX_PACKAGE, 0)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun showTermuxMissingCard() {
        spinner.visibility = View.GONE
        statusText.text = "Установите Termux"
        subText.text = "Окружение не найдено"
        detailText.text = "Для автономной работы Pi Awesome требуется Termux.\n\nУстановите Termux, после чего вернитесь в приложение — агент запустится автоматически."

        primaryBtn.text = "Скачать Termux (GitHub)"
        primaryBtn.setOnClickListener {
            awaitingExternalReturn = true
            openExternalUrl(TERMUX_GITHUB_URL)
        }

        secondaryBtn.visibility = View.VISIBLE
        secondaryBtn.text = "F-Droid"
        secondaryBtn.setOnClickListener {
            awaitingExternalReturn = true
            openExternalUrl(TERMUX_FDROID_URL)
        }

        tertiaryBtn.visibility = View.VISIBLE
        tertiaryBtn.text = "Проверить"
        tertiaryBtn.setOnClickListener { startBootstrapFlow() }

        actionCard.visibility = View.VISIBLE
    }

    private fun showPermissionDeniedCard() {
        spinner.visibility = View.GONE
        statusText.text = "Запуск через Termux"
        subText.text = "Система не дала авто-доступ (MIUI/Android)"
        detailText.text = "Нажмите кнопку ниже: команда скопируется автоматически и откроется Termux.\n\nВставьте её в Termux, нажмите Enter и вернитесь в Pi Awesome — всё остальное сделается само."

        primaryBtn.text = "Скопировать команду и открыть Termux"
        primaryBtn.setOnClickListener {
            copyText("Pi Awesome launch", ONE_TAP_LAUNCH_CMD, "Команда скопирована — вставьте в Termux")
            awaitingExternalReturn = true
            startHealthPolling(showHintAfterDelay = false)
            openTermuxApp()
        }

        secondaryBtn.visibility = View.VISIBLE
        secondaryBtn.text = "Настройки прав"
        secondaryBtn.setOnClickListener {
            awaitingExternalReturn = true
            openAppSettings()
        }

        tertiaryBtn.visibility = View.VISIBLE
        tertiaryBtn.text = "Проверить"
        tertiaryBtn.setOnClickListener { startBootstrapFlow() }

        actionCard.visibility = View.VISIBLE
    }

    private fun ensureServerRunningAndOpen() {
        statusText.text = "Подключение к агенту..."
        subText.text = "127.0.0.1:$WEB_PORT"
        bootStartedAtMs = System.currentTimeMillis()

        executor.execute {
            if (isDestroyedFlag.get()) return@execute
            if (isServerHealthy()) {
                handler.post { loadWebUi() }
                return@execute
            }

            handler.post {
                statusText.text = "Запуск Pi Awesome..."
                subText.text = "Фоновый запуск в Termux..."
                val launched = sendTermuxBackgroundServerCommand()
                if (!launched) {
                    showTermuxExecErrorCard(
                        "Не удалось запустить фоновую службу Termux.\n\nЕсли Termux только что установлен, откройте его один раз для инициализации и включите allow-external-apps = true."
                    )
                    return@post
                }
                startHealthPolling()
            }
        }
    }

    private fun sendTermuxBackgroundServerCommand(): Boolean {
        val script = buildBackgroundServerScript()
        val intent = Intent("com.termux.RUN_COMMAND").apply {
            setClassName(TERMUX_PACKAGE, TERMUX_RUN_SERVICE)
            putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/bash")
            putExtra("com.termux.RUN_COMMAND_ARGUMENTS", arrayOf("-lc", script))
            putExtra("com.termux.RUN_COMMAND_BACKGROUND", true)
            putExtra("com.termux.RUN_COMMAND_WORKDIR", "/data/data/com.termux/files/home")
            putExtra("com.termux.RUN_COMMAND_SESSION_ACTION", "0")
        }
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(intent)
            } else {
                startService(intent)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun buildBackgroundServerScript(): String {
        return buildString {
            append("export PATH=\"\$PREFIX/bin:\$HOME/.local/bin:\$PATH\"; ")
            append("mkdir -p \"\$HOME/.pi-awesome/logs\" \"\$HOME/.termux\"; ")
            append("LOG=\"\$HOME/.pi-awesome/logs/web.log\"; ")
            append("PORT=$WEB_PORT; ")
            append("grep -q '^allow-external-apps[[:space:]]*=[[:space:]]*true' \"\$HOME/.termux/termux.properties\" 2>/dev/null || { echo 'allow-external-apps = true' >> \"\$HOME/.termux/termux.properties\"; command -v termux-reload-settings >/dev/null 2>&1 && termux-reload-settings || true; }; ")
            append("if command -v curl >/dev/null 2>&1 && curl -fsS \"http://127.0.0.1:\$PORT/api/state\" >/dev/null 2>&1; then exit 0; fi; ")
            append("if ! command -v node >/dev/null 2>&1; then pkg update -y >>\"\$LOG\" 2>&1 || true; pkg install -y nodejs curl tar >>\"\$LOG\" 2>&1 || true; fi; ")
            append("PI_BIN=\"\$(command -v pi-awesome 2>/dev/null || true)\"; ")
            append("[ -z \"\$PI_BIN\" ] && [ -x \"\$HOME/.local/bin/pi-awesome\" ] && PI_BIN=\"\$HOME/.local/bin/pi-awesome\"; ")
            append("[ -z \"\$PI_BIN\" ] && [ -x \"\$PREFIX/bin/pi-awesome\" ] && PI_BIN=\"\$PREFIX/bin/pi-awesome\"; ")
            append("if [ -z \"\$PI_BIN\" ]; then curl -fsSL https://raw.githubusercontent.com/Gl1ch5555/awesome-pi-agent/main/install.sh | bash >>\"\$LOG\" 2>&1; PI_BIN=\"\$(command -v pi-awesome 2>/dev/null || echo \"\$PREFIX/bin/pi-awesome\")\"; fi; ")
            append("exec \"\$PI_BIN\" --web-only --web-port \"\$PORT\" >>\"\$LOG\" 2>&1")
        }
    }

    private fun startHealthPolling(showHintAfterDelay: Boolean = true) {
        if (isPolling.getAndSet(true)) return
        bootStartedAtMs = System.currentTimeMillis()

        val pollTask = object : Runnable {
            override fun run() {
                if (isDestroyedFlag.get() || !isPolling.get()) return
                executor.execute {
                    if (isDestroyedFlag.get() || !isPolling.get()) return@execute
                    if (isServerHealthy()) {
                        isPolling.set(false)
                        handler.post { loadWebUi() }
                        return@execute
                    }
                    val elapsedSec = (System.currentTimeMillis() - bootStartedAtMs) / 1000
                    handler.post {
                        if (!isPolling.get()) return@post
                        if (showHintAfterDelay) {
                            if (elapsedSec >= 3 && elapsedSec < 12) {
                                subText.text = "Установка или запуск агента (${elapsedSec}с)..."
                            } else if (elapsedSec >= 12) {
                                subText.text = "Ожидание ответа Termux (${elapsedSec}с)..."
                                if (actionCard.visibility != View.VISIBLE) {
                                    showTermuxSetupHintCard()
                                }
                            }
                        }
                        handler.postDelayed(this, 500)
                    }
                }
            }
        }
        handler.postDelayed(pollTask, 400)
    }

    private fun showTermuxSetupHintCard() {
        detailText.text = "Если это первый запуск, Termux может устанавливать Pi Awesome в фоне (~30с).\n\nЕсли запуск затянулся, убедитесь, что в Termux включён allow-external-apps = true:"

        primaryBtn.text = "Копировать команду и открыть Termux"
        primaryBtn.setOnClickListener {
            copySetupCommand()
            awaitingExternalReturn = true
            openTermuxApp()
        }

        secondaryBtn.visibility = View.VISIBLE
        secondaryBtn.text = "Копировать"
        secondaryBtn.setOnClickListener { copySetupCommand() }

        tertiaryBtn.visibility = View.VISIBLE
        tertiaryBtn.text = "Повторить"
        tertiaryBtn.setOnClickListener { startBootstrapFlow() }

        actionCard.visibility = View.VISIBLE
    }

    private fun showTermuxExecErrorCard(message: String) {
        spinner.visibility = View.GONE
        statusText.text = "Требуется настройка Termux"
        subText.text = "Не удалось запустить сервер"
        detailText.text = message

        primaryBtn.text = "Копировать команду и открыть Termux"
        primaryBtn.setOnClickListener {
            copySetupCommand()
            awaitingExternalReturn = true
            openTermuxApp()
        }

        secondaryBtn.visibility = View.VISIBLE
        secondaryBtn.text = "Настройки прав"
        secondaryBtn.setOnClickListener {
            awaitingExternalReturn = true
            openAppSettings()
        }

        tertiaryBtn.visibility = View.VISIBLE
        tertiaryBtn.text = "Повторить"
        tertiaryBtn.setOnClickListener { startBootstrapFlow() }

        actionCard.visibility = View.VISIBLE
    }

    private fun isServerHealthy(): Boolean {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(WEB_HEALTH_URL).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 500
                readTimeout = 500
                useCaches = false
            }
            val code = conn.responseCode
            code in 200..499
        } catch (_: Exception) {
            false
        } finally {
            conn?.disconnect()
        }
    }

    private fun loadWebUi() {
        if (isDestroyedFlag.get()) return
        statusText.text = "Открытие интерфейса..."
        subText.text = WEB_BASE_URL
        actionCard.visibility = View.GONE
        webView.loadUrl(WEB_BASE_URL)
    }

    private fun copyText(label: String, text: String, toastMsg: String) {
        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText(label, text))
        Toast.makeText(this, toastMsg, Toast.LENGTH_LONG).show()
    }

    private fun copySetupCommand() {
        copyText("Termux allow-external-apps", SETUP_CMD, "Команда скопирована")
    }

    private fun openTermuxApp() {
        val launchIntent = packageManager.getLaunchIntentForPackage(TERMUX_PACKAGE)
        if (launchIntent != null) {
            startActivity(launchIntent)
        } else {
            Toast.makeText(this, "Termux не установлен", Toast.LENGTH_SHORT).show()
        }
    }

    private fun openAppSettings() {
        val intent = Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.fromParts("package", packageName, null)
        )
        startActivity(intent)
    }

    private fun openExternalUrl(url: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (_: Exception) {
            Toast.makeText(this, "Не удалось открыть ссылку", Toast.LENGTH_SHORT).show()
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_FILE_CHOOSER) {
            val callback = filePathCallback
            filePathCallback = null
            if (callback == null) return

            if (resultCode != RESULT_OK || data == null) {
                callback.onReceiveValue(null)
                return
            }

            val uris = mutableListOf<Uri>()
            val clipData = data.clipData
            if (clipData != null) {
                for (i in 0 until clipData.itemCount) {
                    clipData.getItemAt(i)?.uri?.let { uris.add(it) }
                }
            } else {
                data.data?.let { uris.add(it) }
            }
            callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
        } else if (requestCode == REQ_FOLDER_PICKER) {
            if (resultCode != RESULT_OK || data?.data == null) return
            val path = convertTreeUriToPath(data.data!!)
            if (path == null) {
                Toast.makeText(this, "Выберите папку во внутренней памяти или на SD-карте", Toast.LENGTH_LONG).show()
                return
            }
            val quoted = JSONObject.quote(path)
            webView.post {
                webView.evaluateJavascript("window.__onAndroidFolderPicked && window.__onAndroidFolderPicked($quoted);", null)
            }
        }
    }

    private fun convertTreeUriToPath(uri: Uri): String? {
        return try {
            val docId = DocumentsContract.getTreeDocumentId(uri) ?: return null
            val parts = docId.split(":", limit = 2)
            val volume = parts[0]
            val rel = parts.getOrNull(1)?.trimStart('/') ?: ""
            if (volume.equals("primary", ignoreCase = true)) {
                if (rel.isEmpty()) "/storage/emulated/0" else "/storage/emulated/0/$rel"
            } else if (volume.isNotEmpty() && !volume.equals("raw", ignoreCase = true)) {
                if (rel.isEmpty()) "/storage/$volume" else "/storage/$volume/$rel"
            } else if (volume.equals("raw", ignoreCase = true) && rel.isNotEmpty()) {
                "/$rel"
            } else {
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    private inner class AndroidBridge {
        @JavascriptInterface
        fun pickFolder() {
            handler.post {
                try {
                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                    @Suppress("DEPRECATION")
                    startActivityForResult(intent, REQ_FOLDER_PICKER)
                } catch (_: Exception) {
                    Toast.makeText(this@MainActivity, "Не удалось открыть проводник", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_TERMUX_PERMISSION) {
            if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                ensureServerRunningAndOpen()
            } else {
                showPermissionDeniedCard()
            }
        } else if (requestCode == REQ_AUDIO_PERMISSION) {
            val req = pendingWebPermissionRequest
            pendingWebPermissionRequest = null
            if (req != null) {
                if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                    req.grant(req.resources)
                } else {
                    req.deny()
                }
            }
        }
    }
}
