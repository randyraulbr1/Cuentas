package com.randybejerano.save305;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.fragment.app.FragmentActivity;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.Executor;

public class MainActivity extends FragmentActivity {
    private static final String APP_URL = "https://randyraulbr1.github.io/Cuentas/?app=android";
    // Version nativa que ve la pagina (UA "305SaveAndroid/x.y"). El bot del APK la copia a
    // downloads/apk-version.json para que la app sepa cuando hay un APK nuevo.
    private static final String NATIVE_VERSION = "0.6";
    private static final String UPDATE_APK_URL = "https://randyraulbr1.github.io/Cuentas/downloads/305-Save-prueba.apk";
    private static final String UPDATE_FILE = "305-Save-actualizacion.apk";
    private static final String PREFS = "save305_secure_local";
    private static final String KEY_PIN = "pin_hash_v1";
    private static final String KEY_BIOMETRIC = "biometric_enabled";
    private static final String KEY_ATTEMPTS = "failed_attempts";
    private static final String KEY_LOCK_UNTIL = "locked_until";
    private static final int ACCENT = Color.rgb(45, 51, 59);
    private static final int BG = Color.rgb(245, 245, 247);
    private static final int CARD_WHITE = Color.rgb(255, 255, 255);
    private static final int CARD = Color.rgb(237, 237, 240);
    private static final int BRAND = Color.rgb(10, 10, 10);
    private static final int KEY_BG = Color.rgb(234, 234, 237);
    private static final int TEXT = Color.rgb(10, 10, 10);
    private static final int MUTED = Color.rgb(107, 107, 107);

    private FrameLayout root;
    private WebView webView;
    private SharedPreferences prefs;
    private String entered = "";
    private String firstPin = null;
    private TextView dots;
    private TextView title;
    private TextView subtitle;
    private Button primaryButton;
    private volatile boolean unlocked = false;
    private volatile String currentPageUrl = "";
    private static final String APP_ORIGIN_PREFIX = "https://randyraulbr1.github.io/Cuentas/";
    private static final String KEY_SYNC_TOKEN = "sync_token_v1";
    private static final String KEYSTORE_ALIAS = "save305_sync_key";
    private boolean biometricPromptShowing = false;
    private boolean showPinDigits = false;
    // 0 = normal, 1 = pidiendo PIN actual, 2 = nuevo PIN + confirmacion
    private volatile int changeStage = 0;
    private static final int FILE_CHOOSER_REQUEST = 4305;
    private ValueCallback<Uri[]> fileCallback;
    // Actualizacion del APK desde dentro de la app (0.6)
    private long updateDownloadId = -1;
    private boolean installAfterPermission = false;
    private android.content.BroadcastReceiver downloadReceiver;

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(true);
        }
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);
        View decor = getWindow().getDecorView();
        int flags = decor.getSystemUiVisibility();
        flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (android.os.Build.VERSION.SDK_INT >= 26) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        decor.setSystemUiVisibility(flags);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        setContentView(root);

        if (!hasPin()) showPinSetup();
        else {
            showUnlock();
            root.postDelayed(this::tryBiometricAutomatically, 250);
        }
        registerDownloadReceiver();
    }

    private boolean hasPin() {
        return !prefs.getString(KEY_PIN, "").isEmpty();
    }

    private boolean biometricsAvailable() {
        int authenticators = BiometricManager.Authenticators.BIOMETRIC_STRONG |
            BiometricManager.Authenticators.BIOMETRIC_WEAK;
        return BiometricManager.from(this).canAuthenticate(authenticators) ==
            BiometricManager.BIOMETRIC_SUCCESS;
    }

    private void showPinSetup() {
        firstPin = null;
        entered = "";
        buildKeypad("Protege tu dinero", "Crea un PIN de 6 números", "Continuar", false);
    }

    private void showUnlock() {
        firstPin = null;
        entered = "";
        buildKeypad("Ingresa tu PIN", "PIN local de 6 d\u00edgitos", "Entrar", true);
    }

    private void buildKeypad(String heading, String message, String buttonText, boolean unlockMode) {
        root.removeAllViews();
        android.widget.ScrollView scroll = new android.widget.ScrollView(this);
        scroll.setFillViewport(true);
        root.addView(scroll, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // Pantalla limpia, sin tarjeta alrededor: logo, titulo, puntos, teclado y boton.
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setGravity(Gravity.CENTER_HORIZONTAL);
        page.setPadding(dp(32), dp(28), dp(32), dp(24));
        scroll.addView(page, new android.widget.ScrollView.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        View topSpace = new View(this);
        page.addView(topSpace, new LinearLayout.LayoutParams(1, 0, 1f));

        TextView logo = new TextView(this);
        // Mismo logo que el icono de la app: "305" blanco y "SAVE" gris sobre negro.
        android.text.SpannableString logoText = new android.text.SpannableString("305\nSAVE");
        logoText.setSpan(new android.text.style.RelativeSizeSpan(0.5f), 4, 8, 0);
        logoText.setSpan(new android.text.style.ForegroundColorSpan(Color.rgb(170, 170, 170)), 4, 8, 0);
        logo.setText(logoText);
        logo.setTextColor(Color.WHITE);
        logo.setTextSize(15);
        logo.setLineSpacing(0, 0.85f);
        logo.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        logo.setGravity(Gravity.CENTER);
        logo.setBackground(rounded(BRAND, dp(13)));
        page.addView(logo, linear(dp(52), dp(52), 0, 0, 0, dp(18)));

        title = label(heading, 20, TEXT, true);
        page.addView(title, linear(-1, -2, 0, 0, 0, dp(4)));
        subtitle = label(message, 14, MUTED, false);
        subtitle.setGravity(Gravity.CENTER);
        page.addView(subtitle, linear(-1, -2, 0, 0, 0, dp(22)));

        dots = label("", 20, TEXT, true);
        dots.setGravity(Gravity.CENTER);
        dots.setLetterSpacing(0.12f);
        LinearLayout dotsRow = new LinearLayout(this);
        dotsRow.setOrientation(LinearLayout.HORIZONTAL);
        dotsRow.setGravity(Gravity.CENTER);
        dotsRow.addView(dots, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(36)));
        if (!unlockMode) {
            TextView eye = label(showPinDigits ? "Ocultar" : "Ver", 13, MUTED, true);
            eye.setGravity(Gravity.CENTER);
            eye.setPadding(dp(10), 0, dp(4), 0);
            eye.setContentDescription("Mostrar u ocultar PIN");
            eye.setOnClickListener(v -> {
                showPinDigits = !showPinDigits;
                eye.setText(showPinDigits ? "Ocultar" : "Ver");
                updateDots();
            });
            dotsRow.addView(eye, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(36)));
        }
        page.addView(dotsRow, linear(-1, dp(36), 0, 0, 0, dp(24)));

        // Teclado de 3 columnas, como el de un telefono: 1-9, luego vacio, 0 y borrar.
        LinearLayout keypad = new LinearLayout(this);
        keypad.setOrientation(LinearLayout.VERTICAL);
        String[][] rows = {
            {"1", "2", "3"}, {"4", "5", "6"}, {"7", "8", "9"}, {"", "0", "⌫"}
        };
        for (String[] row : rows) {
            LinearLayout line = new LinearLayout(this);
            line.setOrientation(LinearLayout.HORIZONTAL);
            for (String key : row) {
                View cell;
                if (key.isEmpty()) cell = new View(this);
                else if (key.equals("⌫")) {
                    Button erase = numberButton(key);
                    erase.setBackground(null);
                    erase.setTextColor(MUTED);
                    erase.setContentDescription("Borrar");
                    erase.setOnClickListener(v -> eraseDigit());
                    cell = erase;
                } else cell = numberButton(key);
                LinearLayout.LayoutParams lp = weightButton();
                lp.setMargins(dp(5), 0, dp(5), 0);
                line.addView(cell, lp);
            }
            keypad.addView(line, linear(-1, dp(58), 0, 0, 0, dp(10)));
        }
        LinearLayout.LayoutParams keypadLp = linear(-1, -2, 0, 0, 0, dp(14));
        page.addView(keypad, keypadLp);

        primaryButton = new Button(this);
        primaryButton.setText(buttonText);
        primaryButton.setTextColor(Color.WHITE);
        primaryButton.setTextSize(15);
        primaryButton.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        primaryButton.setAllCaps(false);
        primaryButton.setEnabled(false);
        primaryButton.setAlpha(.35f);
        primaryButton.setBackground(rounded(BRAND, dp(14)));
        primaryButton.setStateListAnimator(null); primaryButton.setElevation(0);
        primaryButton.setOnClickListener(v -> {
            if (unlockMode) checkPin();
            else continueSetup();
        });
        page.addView(primaryButton, linear(-1, dp(50), dp(5), 0, dp(5), dp(6)));

        if (changeStage > 0) {
            page.addView(textButton("Cancelar", v -> finishChangePin(false)), linear(-1, dp(44), 0, 0, 0, 0));
        } else if (unlockMode && biometricsAvailable()) {
            boolean bioEnabled = prefs.getBoolean(KEY_BIOMETRIC, false);
            page.addView(textButton(bioEnabled ? "Usar huella o rostro" : "Activar huella o rostro",
                v -> showBiometric(!bioEnabled, false)), linear(-1, dp(44), 0, 0, 0, 0));
        }

        View bottomSpace = new View(this);
        page.addView(bottomSpace, new LinearLayout.LayoutParams(1, 0, 1f));
        updateDots();
    }

    private Button textButton(String text, View.OnClickListener onClick) {
        Button b = new Button(this);
        b.setText(text);
        b.setTextColor(TEXT);
        b.setTextSize(14);
        b.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        b.setAllCaps(false);
        b.setBackground(null);
        b.setStateListAnimator(null); b.setElevation(0);
        b.setOnClickListener(onClick);
        return b;
    }

    private Button numberButton(String value) {
        Button button = new Button(this);
        button.setText(value);
        button.setTextColor(TEXT);
        button.setTextSize(22);
        button.setTypeface(Typeface.DEFAULT, Typeface.NORMAL);
        button.setAllCaps(false);
        button.setPadding(0, 0, 0, 0);
        button.setBackground(rounded(KEY_BG, dp(14)));
        button.setStateListAnimator(null); button.setElevation(0);
        button.setOnClickListener(v -> addDigit(value));
        return button;
    }

    private void addDigit(String digit) {
        if (entered.length() >= 6 || !digit.matches("\\d")) return;
        entered += digit;
        updateDots();
    }

    private void eraseDigit() {
        if (!entered.isEmpty()) entered = entered.substring(0, entered.length() - 1);
        updateDots();
        String hint;
        if (changeStage == 1) hint = "Escribe tu PIN actual";
        else if (firstPin != null) hint = "Confirma el mismo PIN";
        else if (changeStage == 2) hint = "Escribe tu PIN nuevo de 6 n\u00fameros";
        else hint = hasPin() ? "PIN local de 6 d\u00edgitos" : "Crea un PIN de 6 números";
        subtitle.setText(hint);
        subtitle.setTextColor(MUTED);
    }

    private void updateDots() {
        StringBuilder value = new StringBuilder();
        for (int i = 0; i < 6; i++) {
            if (i > 0) value.append("  ");
            if (i < entered.length()) value.append(showPinDigits ? entered.charAt(i) : '\u25cf');
            else value.append('\u25cb');
        }
        dots.setText(value.toString());
        boolean ready = entered.length() == 6;
        primaryButton.setEnabled(ready);
        primaryButton.setAlpha(ready ? 1f : .35f);
    }

    private void continueSetup() {
        if (entered.length() != 6) return;
        if (firstPin == null) {
            firstPin = entered;
            entered = "";
            title.setText("Confirma tu PIN");
            subtitle.setText("Escríbelo nuevamente");
            primaryButton.setText(changeStage == 2 ? "Guardar PIN" : "Guardar y entrar");
            updateDots();
            return;
        }
        if (!firstPin.equals(entered)) {
            entered = "";
            firstPin = null;
            title.setText(changeStage == 2 ? "PIN nuevo" : "Protege tu dinero");
            subtitle.setText("Los PIN no coinciden. Comienza otra vez.");
            subtitle.setTextColor(Color.rgb(200, 40, 40));
            primaryButton.setText("Continuar");
            updateDots();
            return;
        }
        prefs.edit().putString(KEY_PIN, sha256(entered))
            .putInt(KEY_ATTEMPTS, 0).remove(KEY_LOCK_UNTIL).apply();
        entered = "";
        if (changeStage == 2) { finishChangePin(true); return; }
        if (biometricsAvailable()) showBiometric(true, true);
        else openApp();
    }

    private void checkPin() {
        long lockUntil = prefs.getLong(KEY_LOCK_UNTIL, 0);
        if (lockUntil > System.currentTimeMillis()) {
            long seconds = (lockUntil - System.currentTimeMillis() + 999) / 1000;
            subtitle.setText("Espera " + (seconds / 60) + ":" + String.format("%02d", seconds % 60));
            subtitle.setTextColor(Color.rgb(200, 40, 40));
            return;
        }
        if (sha256(entered).equals(prefs.getString(KEY_PIN, ""))) {
            prefs.edit().putInt(KEY_ATTEMPTS, 0).remove(KEY_LOCK_UNTIL).apply();
            if (changeStage == 1) {
                changeStage = 2;
                firstPin = null;
                entered = "";
                buildKeypad("PIN nuevo", "Escribe tu PIN nuevo de 6 n\u00fameros", "Continuar", false);
                return;
            }
            openApp();
            return;
        }
        int attempts = prefs.getInt(KEY_ATTEMPTS, 0) + 1;
        SharedPreferences.Editor edit = prefs.edit().putInt(KEY_ATTEMPTS, attempts);
        if (attempts >= 3) {
            edit.putInt(KEY_ATTEMPTS, 0)
                .putLong(KEY_LOCK_UNTIL, System.currentTimeMillis() + 5 * 60 * 1000L);
            subtitle.setText("3 intentos incorrectos. Espera 5 minutos.");
        } else subtitle.setText("PIN incorrecto. Quedan " + (3 - attempts) + " intentos.");
        edit.apply();
        subtitle.setTextColor(Color.rgb(200, 40, 40));
        entered = "";
        updateDots();
    }

    private void tryBiometricAutomatically() {
        if (!unlocked && hasPin() && biometricsAvailable() &&
            prefs.getBoolean(KEY_BIOMETRIC, false)) showBiometric(false, false);
    }

    private void showBiometric(boolean firstSetup, boolean autoOpenOnDecline) {
        if (biometricPromptShowing || unlocked) return;
        biometricPromptShowing = true;
        int authenticators = BiometricManager.Authenticators.BIOMETRIC_STRONG |
            BiometricManager.Authenticators.BIOMETRIC_WEAK;
        Executor executor = getMainExecutor();
        BiometricPrompt prompt = new BiometricPrompt(this, executor,
            new BiometricPrompt.AuthenticationCallback() {
                @Override public void onAuthenticationSucceeded(
                    BiometricPrompt.AuthenticationResult result) {
                    super.onAuthenticationSucceeded(result);
                    biometricPromptShowing = false;
                    prefs.edit().putBoolean(KEY_BIOMETRIC, true).apply();
                    openApp();
                }
                @Override public void onAuthenticationError(int code, CharSequence message) {
                    super.onAuthenticationError(code, message);
                    biometricPromptShowing = false;
                    if (firstSetup) prefs.edit().putBoolean(KEY_BIOMETRIC, false).apply();
                    if (autoOpenOnDecline) {
                        openApp();
                    } else {
                        subtitle.setText("Usa tu PIN para entrar");
                        subtitle.setTextColor(MUTED);
                    }
                }
                @Override public void onAuthenticationFailed() {
                    super.onAuthenticationFailed();
                    subtitle.setText("No se reconoció. Inténtalo otra vez.");
                    subtitle.setTextColor(Color.rgb(200, 40, 40));
                }
            });
        BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
            .setTitle(firstSetup ? "Activa el acceso rápido" : "Desbloquea 305 Save")
            .setSubtitle("Usa la huella o el rostro configurado en tu teléfono")
            .setNegativeButtonText(firstSetup ? "Ahora no" : "Usar PIN")
            .setAllowedAuthenticators(authenticators)
            .build();
        prompt.authenticate(info);
    }

    private void openApp() {
        if (unlocked) return;
        unlocked = true;
        biometricPromptShowing = false;
        root.removeAllViews();
        configureWebView();
        root.addView(webView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        webView.loadUrl(APP_URL);
    }

    private void configureWebView() {
        webView = new WebView(this);
        webView.setBackgroundColor(BG);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " 305SaveAndroid/" + NATIVE_VERSION);
        webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);
        webView.setWebChromeClient(new WebChromeClient() {
            // Permite <input type="file"> (importar CSV o un archivo de respaldo).
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                try {
                    startActivityForResult(Intent.createChooser(intent, "Elegir archivo"), FILE_CHOOSER_REQUEST);
                } catch (Exception e) {
                    fileCallback = null;
                    callback.onReceiveValue(null);
                    return false;
                }
                return true;
            }
            @Override public boolean onCreateWindow(WebView view, boolean isDialog,
                    boolean isUserGesture, android.os.Message resultMsg) {
                WebView popup = new WebView(MainActivity.this);
                WebSettings popupSettings = popup.getSettings();
                popupSettings.setJavaScriptEnabled(true);
                popupSettings.setDomStorageEnabled(true);
                popupSettings.setSupportMultipleWindows(true);
                popupSettings.setJavaScriptCanOpenWindowsAutomatically(true);
                CookieManager.getInstance().setAcceptThirdPartyCookies(popup, true);

                android.app.Dialog dialog = new android.app.Dialog(MainActivity.this,
                    android.R.style.Theme_Black_NoTitleBar_Fullscreen);
                FrameLayout popupRoot = new FrameLayout(MainActivity.this);
                popupRoot.setBackgroundColor(BG);
                Button closeBtn = new Button(MainActivity.this);
                closeBtn.setText("\u2715");
                closeBtn.setTextColor(TEXT);
                closeBtn.setBackground(rounded(CARD, dp(20)));
                closeBtn.setOnClickListener(v -> dialog.dismiss());
                FrameLayout.LayoutParams webLp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
                webLp.topMargin = dp(48);
                popupRoot.addView(popup, webLp);
                FrameLayout.LayoutParams closeLp = new FrameLayout.LayoutParams(dp(40), dp(40));
                closeLp.gravity = Gravity.TOP | Gravity.END;
                closeLp.topMargin = dp(4);
                closeLp.rightMargin = dp(8);
                popupRoot.addView(closeBtn, closeLp);
                dialog.setContentView(popupRoot);
                dialog.setOnDismissListener(d -> popup.destroy());

                popup.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                        Uri uri = request.getUrl();
                        String host = uri.getHost() == null ? "" : uri.getHost();
                        if (host.endsWith("github.io")) {
                            dialog.dismiss();
                            webView.loadUrl(uri.toString());
                            return true;
                        }
                        String scheme = uri.getScheme();
                        if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) {
                            handleNonHttpUri(uri, webView);
                            return true;
                        }
                        return false;
                    }
                });
                popup.setWebChromeClient(new WebChromeClient());

                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(popup);
                resultMsg.sendToTarget();
                dialog.show();
                return true;
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                currentPageUrl = url == null ? "" : url;
                super.onPageStarted(view, url, favicon);
            }
            @Override public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                currentPageUrl = url == null ? "" : url;
                super.doUpdateVisitedHistory(view, url, isReload);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                if ("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme)) return false;
                handleNonHttpUri(uri, view);
                return true;
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) view.loadDataWithBaseURL(null,
                    "<html><body style='background:#080a0f;color:#fff;font-family:sans-serif;padding:32px;text-align:center'>" +
                    "<h2>305 Save</h2><p>No hay conexión. Revisa el internet y vuelve a abrir la app.</p>" +
                    "<button onclick=\"location.href='" + APP_URL + "'\" style='padding:14px 22px;border:0;border-radius:12px'>Reintentar</button>" +
                    "</body></html>", "text/html", "UTF-8", null);
            }
        });
    }

    /**
     * Abre un URI que no es http/https. Soporta el esquema "intent://" (usado para
     * abrir apps nativas como la de un banco, con S.browser_fallback_url incluido)
     * ademas de otros esquemas simples (tel:, mailto:, etc).
     */
    private void handleNonHttpUri(Uri uri, WebView fallbackWebView) {
        try {
            if ("intent".equalsIgnoreCase(uri.getScheme())) {
                Intent intent = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME);
                try {
                    startActivity(intent);
                } catch (Exception notInstalled) {
                    String fallbackUrl = intent.getStringExtra("browser_fallback_url");
                    if (fallbackUrl != null && fallbackWebView != null) fallbackWebView.loadUrl(fallbackUrl);
                }
            } else {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            }
        } catch (Exception ignored) {}
    }

    /* ---------- Actualizar el APK desde la app ---------- */
    private boolean canInstallPackages() {
        return android.os.Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls();
    }

    private void beginUpdate() {
        if (updateDownloadId != -1) { notifyUpdate("descargando"); return; }
        if (!canInstallPackages()) {
            installAfterPermission = true;
            notifyUpdate("permiso");
            try {
                startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getPackageName())));
            } catch (Exception e) {
                installAfterPermission = false;
                notifyUpdate("error");
            }
            return;
        }
        startUpdateDownload();
    }

    private void startUpdateDownload() {
        try {
            java.io.File dir = getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS);
            if (dir != null) {
                java.io.File old = new java.io.File(dir, UPDATE_FILE);
                if (old.exists()) old.delete();
            }
            android.app.DownloadManager dm = (android.app.DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            android.app.DownloadManager.Request req = new android.app.DownloadManager.Request(
                Uri.parse(UPDATE_APK_URL + "?t=" + System.currentTimeMillis()));
            req.setTitle("305 Save");
            req.setDescription("Descargando la versi\u00f3n nueva");
            req.setMimeType("application/vnd.android.package-archive");
            req.setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE);
            req.setDestinationInExternalFilesDir(this, android.os.Environment.DIRECTORY_DOWNLOADS, UPDATE_FILE);
            updateDownloadId = dm.enqueue(req);
            notifyUpdate("descargando");
        } catch (Exception e) {
            updateDownloadId = -1;
            notifyUpdate("error");
        }
    }

    private void registerDownloadReceiver() {
        downloadReceiver = new android.content.BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) {
                long id = intent.getLongExtra(android.app.DownloadManager.EXTRA_DOWNLOAD_ID, -1);
                if (id == -1 || id != updateDownloadId) return;
                updateDownloadId = -1;
                onUpdateDownloaded(id);
            }
        };
        android.content.IntentFilter filter = new android.content.IntentFilter(android.app.DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        try {
            if (android.os.Build.VERSION.SDK_INT >= 33) registerReceiver(downloadReceiver, filter, Context.RECEIVER_EXPORTED);
            else registerReceiver(downloadReceiver, filter);
        } catch (Exception e) { downloadReceiver = null; }
    }

    private void onUpdateDownloaded(long id) {
        android.app.DownloadManager dm = (android.app.DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
        boolean ok = false;
        android.database.Cursor c = null;
        try {
            c = dm.query(new android.app.DownloadManager.Query().setFilterById(id));
            if (c != null && c.moveToFirst()) {
                int col = c.getColumnIndex(android.app.DownloadManager.COLUMN_STATUS);
                ok = col >= 0 && c.getInt(col) == android.app.DownloadManager.STATUS_SUCCESSFUL;
            }
        } catch (Exception ignored) {
        } finally { if (c != null) c.close(); }
        java.io.File dir = getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS);
        java.io.File apk = dir == null ? null : new java.io.File(dir, UPDATE_FILE);
        if (!ok || apk == null || !apk.exists() || apk.length() < 1024) { notifyUpdate("error"); return; }
        try {
            Uri uri = androidx.core.content.FileProvider.getUriForFile(this, getPackageName() + ".updates", apk);
            Intent install = new Intent(Intent.ACTION_VIEW);
            install.setDataAndType(uri, "application/vnd.android.package-archive");
            install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(install);
            notifyUpdate("instalando");
        } catch (Exception e) {
            notifyUpdate("error");
        }
    }

    private void notifyUpdate(String estado) {
        if (webView == null) return;
        webView.post(() -> webView.evaluateJavascript(
            "window.onAndroidUpdate && window.onAndroidUpdate('" + estado + "')", null));
    }

    private String sha256(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] bytes = digest.digest(("305-save-native-pin:" + value).getBytes(StandardCharsets.UTF_8));
            StringBuilder out = new StringBuilder();
            for (byte b : bytes) out.append(String.format("%02x", b));
            return out.toString();
        } catch (Exception error) {
            return "";
        }
    }

    private TextView label(String text, int size, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setGravity(Gravity.CENTER);
        if (bold) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        return view;
    }

    private android.graphics.drawable.GradientDrawable rounded(int color, int radius) {
        android.graphics.drawable.GradientDrawable drawable = new android.graphics.drawable.GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(radius);
        return drawable;
    }

    private android.graphics.drawable.GradientDrawable roundedBordered(int color, int radius, int strokeColor) {
        android.graphics.drawable.GradientDrawable drawable = rounded(color, radius);
        drawable.setStroke(dp(1), strokeColor);
        return drawable;
    }

    private LinearLayout.LayoutParams linear(int width, int height, int l, int t, int r, int b) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(width, height);
        lp.setMargins(dp(l), dp(t), dp(r), dp(b));
        return lp;
    }

    private LinearLayout.LayoutParams weightButton() {
        return new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != FILE_CHOOSER_REQUEST || fileCallback == null) return;
        Uri[] result = null;
        if (resultCode == RESULT_OK && data != null && data.getData() != null) result = new Uri[] { data.getData() };
        fileCallback.onReceiveValue(result);
        fileCallback = null;
    }

    @Override public void onBackPressed() {
        if (changeStage > 0) { finishChangePin(false); return; }
        if (unlocked && webView != null && webView.canGoBack()) webView.goBack();
        else if (unlocked) super.onBackPressed();
    }

    @Override protected void onResume() {
        super.onResume();
        if (webView != null) { webView.onResume(); webView.resumeTimers(); }
        if (installAfterPermission) {
            installAfterPermission = false;
            if (canInstallPackages()) startUpdateDownload();
            else notifyUpdate("sinPermiso");
        }
    }

    @Override protected void onPause() {
        if (webView != null) { webView.onPause(); webView.pauseTimers(); }
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (downloadReceiver != null) { try { unregisterReceiver(downloadReceiver); } catch (Exception ignored) {} downloadReceiver = null; }
        if (webView != null) { webView.loadUrl("about:blank"); webView.destroy(); }
        super.onDestroy();
    }

    /**
     * Puente para que la pagina web pida cambiar el PIN nativo.
     * Pide el PIN actual y luego el nuevo. No borra ningun dato.
     */
    private class AndroidBridge {
        @JavascriptInterface
        public void requestChangePin() {
            runOnUiThread(MainActivity.this::startChangePin);
        }

        /*
         * Baja el APK nuevo de 305 Save y abre el instalador de Android.
         * Solo baja el archivo fijo de la pagina de 305 Save; Android pide
         * confirmar la instalacion y los datos se quedan.
         */
        @JavascriptInterface
        public void installUpdate() {
            if (!unlocked || changeStage != 0 || !currentPageUrl.startsWith(APP_ORIGIN_PREFIX)) return;
            runOnUiThread(MainActivity.this::beginUpdate);
        }

        @JavascriptInterface
        public String nativeVersion() {
            return NATIVE_VERSION;
        }

        /*
         * Token de GitHub para sincronizar los datos. Se guarda cifrado con una
         * llave del Android Keystore y solo se entrega a la pagina de 305 Save
         * despues de desbloquear la app con el PIN o la huella.
         */
        @JavascriptInterface
        public boolean setSyncToken(String token) {
            if (!puedeUsarToken()) return false;
            try {
                if (token == null || token.trim().isEmpty()) { prefs.edit().remove(KEY_SYNC_TOKEN).apply(); return true; }
                prefs.edit().putString(KEY_SYNC_TOKEN, cifrar(token.trim())).apply();
                return true;
            } catch (Exception e) { return false; }
        }

        @JavascriptInterface
        public String getSyncToken() {
            if (!puedeUsarToken()) return "";
            try {
                String guardado = prefs.getString(KEY_SYNC_TOKEN, "");
                return guardado.isEmpty() ? "" : descifrar(guardado);
            } catch (Exception e) { return ""; }
        }

        @JavascriptInterface
        public boolean hasSyncToken() {
            return !prefs.getString(KEY_SYNC_TOKEN, "").isEmpty();
        }

        @JavascriptInterface
        public void clearSyncToken() {
            if (!currentPageUrl.startsWith(APP_ORIGIN_PREFIX)) return;
            prefs.edit().remove(KEY_SYNC_TOKEN).apply();
        }
    }

    private boolean puedeUsarToken() {
        return unlocked && changeStage == 0 && currentPageUrl.startsWith(APP_ORIGIN_PREFIX);
    }

    private javax.crypto.SecretKey llaveToken() throws Exception {
        java.security.KeyStore ks = java.security.KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEYSTORE_ALIAS)) {
            return ((java.security.KeyStore.SecretKeyEntry) ks.getEntry(KEYSTORE_ALIAS, null)).getSecretKey();
        }
        javax.crypto.KeyGenerator kg = javax.crypto.KeyGenerator.getInstance(
            android.security.keystore.KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(new android.security.keystore.KeyGenParameterSpec.Builder(KEYSTORE_ALIAS,
            android.security.keystore.KeyProperties.PURPOSE_ENCRYPT | android.security.keystore.KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(android.security.keystore.KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(android.security.keystore.KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
        return kg.generateKey();
    }

    private String cifrar(String texto) throws Exception {
        javax.crypto.Cipher c = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
        c.init(javax.crypto.Cipher.ENCRYPT_MODE, llaveToken());
        byte[] iv = c.getIV();
        byte[] datos = c.doFinal(texto.getBytes(StandardCharsets.UTF_8));
        return android.util.Base64.encodeToString(iv, android.util.Base64.NO_WRAP) + ":" +
            android.util.Base64.encodeToString(datos, android.util.Base64.NO_WRAP);
    }

    private String descifrar(String guardado) throws Exception {
        String[] partes = guardado.split(":", 2);
        byte[] iv = android.util.Base64.decode(partes[0], android.util.Base64.NO_WRAP);
        byte[] datos = android.util.Base64.decode(partes[1], android.util.Base64.NO_WRAP);
        javax.crypto.Cipher c = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
        c.init(javax.crypto.Cipher.DECRYPT_MODE, llaveToken(), new javax.crypto.spec.GCMParameterSpec(128, iv));
        return new String(c.doFinal(datos), StandardCharsets.UTF_8);
    }

    private void startChangePin() {
        if (!unlocked || webView == null || changeStage > 0) return;
        changeStage = 1;
        firstPin = null;
        entered = "";
        showPinDigits = false;
        root.removeAllViews();
        buildKeypad("Cambiar PIN", "Escribe tu PIN actual", "Continuar", true);
    }

    private void finishChangePin(boolean saved) {
        changeStage = 0;
        firstPin = null;
        entered = "";
        showPinDigits = false;
        root.removeAllViews();
        if (webView == null) { unlocked = false; showUnlock(); return; }
        root.addView(webView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        if (saved) {
            webView.evaluateJavascript(
                "window.onAndroidPinChanged && window.onAndroidPinChanged();", null);
        }
    }
}
