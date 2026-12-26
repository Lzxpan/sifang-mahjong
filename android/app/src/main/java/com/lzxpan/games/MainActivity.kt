package com.lzxpan.games

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.webkit.*
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.credentials.*
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.gms.ads.*
import com.google.android.gms.ads.rewarded.*
import com.google.android.libraries.identity.googleid.*
import com.google.android.ump.*
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.ByteArrayInputStream

class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private val origin = if (BuildConfig.DEBUG) BuildConfig.SERVICE else "https://appassets.androidplatform.net"
    private val consent by lazy { UserMessagingPlatform.getConsentInformation(this) }
    private var working = false
    private var adsReady = false

    // 本機遊戲才可使用原生登入和廣告。僅接收最上層頁面訊息，外部網頁不能載入。
    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val frame = FrameLayout(this)
        web = WebView(this)
        frame.addView(web)
        setContentView(frame)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        ViewCompat.setOnApplyWindowInsetsListener(frame) { v, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.systemBars())
            v.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            insets
        }
        web.setBackgroundColor(Color.rgb(14,26,29))
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            javaScriptCanOpenWindowsAutomatically = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            mediaPlaybackRequiresUserGesture = true
        }
        val assets = WebViewAssetLoader.Builder()
            .setDomain(Uri.parse(origin).encodedAuthority!!).setHttpAllowed(BuildConfig.DEBUG)
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val u = request.url
                val local = u.scheme + "://" + u.encodedAuthority == origin
                if (local && !u.path.orEmpty().startsWith("/mobile/") && u.path != "/health") {
                    return assets.shouldInterceptRequest(u) ?: missing()
                }
                if (u.scheme + "://" + u.encodedAuthority == BuildConfig.SERVICE) return null
                return missing()
            }
            private fun missing() = WebResourceResponse("text/plain","utf-8",404,"Not Found",emptyMap(),ByteArrayInputStream(byteArrayOf()))
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onJsConfirm(view: WebView, url: String, message: String, result: JsResult): Boolean {
                android.app.AlertDialog.Builder(this@MainActivity).setTitle(R.string.app_name).setMessage(message)
                    .setNegativeButton("取消") { _, _ -> result.cancel() }.setPositiveButton("同意") { _, _ -> result.confirm() }
                    .setOnCancelListener { result.cancel() }.show()
                return true
            }
        }
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            web.loadDataWithBaseURL(null,"<h2>請更新 Android System WebView 後重新開啟遊戲。</h2>","text/html","utf-8",null)
            return
        }
        WebViewCompat.addWebMessageListener(web,"GameHost",setOf(origin)) { _, message, _, mainFrame, reply ->
            if (!mainFrame) return@addWebMessageListener
            val obj = runCatching { JSONObject(message.data ?: "") }.getOrNull() ?: return@addWebMessageListener
            val id = obj.optInt("id")
            fun respond(data: JSONObject) {
                reply.postMessage(data.put("id",id).toString())
            }
            if (obj.optString("op") == "config") {
                val config = JSONObject().put("base",BuildConfig.SERVICE).put("debug",BuildConfig.DEBUG)
                if (BuildConfig.DEBUG) {
                    val qa = getSharedPreferences("qa",MODE_PRIVATE)
                    val fixture = qa.getString("fixture",null) ?: java.util.UUID.randomUUID().toString()
                    qa.edit().putString("fixture",fixture).apply()
                    config.put("fixture",fixture)
                }
                respond(config)
                return@addWebMessageListener
            }
            // 按帳號保存這台裝置的偏好與遊戲進度，避免 WebView 重建儲存空間時遺失。
            val op = obj.optString("op")
            if (op == "prefs") {
                val key = obj.optString("account")
                val board = getSharedPreferences(op, MODE_PRIVATE)
                if (!key.matches(Regex("[a-f0-9]{16}")) || obj.optString("save").length > 1_048_576) {
                    respond(JSONObject().put("error","無法辨識遊戲設定。"))
                } else if (obj.has("save")) {
                    val snapshot = obj.optString("save")
                    val update = board.edit()
                    if (snapshot.isEmpty()) update.remove(key) else update.putString(key,snapshot)
                    update.apply()
                    respond(JSONObject().put("state","ok"))
                } else respond(JSONObject().put("state",board.getString(key,"")))
                return@addWebMessageListener
            }
            if (working) {
                respond(JSONObject().put("error","請稍候，上一個操作仍在進行。"))
                return@addWebMessageListener
            }
            working = true
            fun done(key: String, value: String) {
                working = false
                if (!isDestroyed) respond(JSONObject().put(key,value))
            }
            when (obj.optString("op")) {
                "login" -> lifecycleScope.launch {
                    try {
                        val option = GetSignInWithGoogleOption.Builder(BuildConfig.GOOGLE_CLIENT)
                            .setNonce(obj.getString("nonce")).build()
                        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
                        val result = CredentialManager.create(this@MainActivity).getCredential(this@MainActivity,request)
                        val credential = result.credential as? CustomCredential ?: error("credential")
                        require(credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL)
                        done("token",GoogleIdTokenCredential.createFrom(credential.data).idToken)
                    } catch (_: androidx.credentials.exceptions.NoCredentialException) {
                        done("error","找不到可用的 Google 帳號，請先在裝置上登入。")
                    } catch (_: Exception) { done("error","未完成 Google 登入，請確認帳號和網路後再試。") }
                }
                "logout" -> lifecycleScope.launch {
                    runCatching { CredentialManager.create(this@MainActivity).clearCredentialState(ClearCredentialStateRequest()) }
                    done("state","out")
                }
                "ad" -> showReward(obj.optString("ticket"),::done)
                "policy" -> {
                    // 僅在外部瀏覽器開啟本遊戲的政策頁，外部網頁無法使用遊戲的登入或廣告功能。
                    val url = Uri.parse("https://lzxpan.github.io/sifang-mahjong/privacy.html")
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, url)) }
                        .onSuccess { done("state","ok") }
                        .onFailure { done("error","請使用瀏覽器開啟 $url") }
                }
                "privacy" -> UserMessagingPlatform.showPrivacyOptionsForm(this) {
                    if (it == null) done("state","ok") else done("error","目前沒有可變更的廣告隱私選項。")
                }
                else -> done("error","無效的操作")
            }
        }
        onBackPressedDispatcher.addCallback(this,object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                web.evaluateJavascript("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))") {
                    if (it == "true") moveTaskToBack(true)
                }
            }
        })
        web.loadUrl(origin + "/index.html")
        if (!BuildConfig.DEBUG) {
            consent.requestConsentInfoUpdate(this,ConsentRequestParameters.Builder().build(),{
                UserMessagingPlatform.loadAndShowConsentFormIfRequired(this) { prepareAds() }
            },{ prepareAds() })
        } else prepareAds()
    }

    private fun prepareAds() {
        if (!BuildConfig.DEBUG && !consent.canRequestAds()) return
        // 2026-12-26 Steve Peng。兩款遊戲開放青少年使用，所有廣告均套用相同保護，無須取得生日。
        MobileAds.setRequestConfiguration(MobileAds.getRequestConfiguration().toBuilder()
            .setAgeRestrictedTreatment(AgeRestrictedTreatment.TEEN)
            .setMaxAdContentRating(RequestConfiguration.MAX_AD_CONTENT_RATING_G)
            .build())
        MobileAds.initialize(this) { adsReady = true }
    }

    // 回傳觀看結果，正式點數由伺服器核對 AdMob 簽署的獎勵通知後入帳。
    private fun showReward(ticket: String, done: (String,String)->Unit) {
        if (!adsReady || (!BuildConfig.DEBUG && !consent.canRequestAds()) ||
            !ticket.matches(Regex("[a-zA-Z0-9_-]{20,80}"))) {
            prepareAds()
            return done("error","廣告尚未就緒，請稍後再試。")
        }
        RewardedAd.load(this,BuildConfig.REWARD,AdRequest.Builder().build(),object: RewardedAdLoadCallback() {
            override fun onAdFailedToLoad(error: LoadAdError) = done("error","目前沒有可播放的廣告，請稍後再試。")
            override fun onAdLoaded(ad: RewardedAd) {
                if (isFinishing || isDestroyed || !hasWindowFocus()) return done("error","請回到大廳再試。")
                var earned = false
                ad.setServerSideVerificationOptions(ServerSideVerificationOptions.Builder().setCustomData(ticket).build())
                ad.fullScreenContentCallback = object: FullScreenContentCallback() {
                    override fun onAdDismissedFullScreenContent() = done("state",if (earned) "earned" else "skipped")
                    override fun onAdFailedToShowFullScreenContent(error: AdError) = done("error","暫時無法播放，請稍後再試。")
                }
                ad.show(this@MainActivity) { earned = true }
            }
        })
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) WindowCompat.getInsetsController(window,window.decorView).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
    }
    override fun onPause() { if (::web.isInitialized) web.onPause(); super.onPause() }
    override fun onResume() { super.onResume(); if (::web.isInitialized) web.onResume() }
    override fun onDestroy() { if (::web.isInitialized) web.destroy(); super.onDestroy() }
}
