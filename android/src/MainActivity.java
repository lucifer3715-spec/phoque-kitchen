package cn.ameibao.kitchen;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/";
    private final ExecutorService vision = Executors.newFixedThreadPool(2);
    private WebView web;
    private KitchenDb db;
    private Media media;

    @SuppressLint("SetJavaScriptEnabled")
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        db = new KitchenDb(getApplicationContext());
        web = new WebView(this);
        media = new Media(this, web);
        web.setBackgroundColor(0xfffff9ee);
        getWindow().setStatusBarColor(0xfffff9ee);
        getWindow().setNavigationBarColor(0xfffff9ee);
        View decor = getWindow().getDecorView();
        decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR |
                View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        if (Build.VERSION.SDK_INT >= 35) {
            decor.setBackgroundColor(0xfffff9ee);
            decor.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        web.setWebViewClient(new LocalClient());
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                return media.choose(callback, params);
            }
        });
        web.addJavascriptInterface(new Bridge(), "KitchenNative");
        web.loadUrl(HOME);
        if (state == null) media.receive(getIntent());
    }

    private static boolean local(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getEncodedAuthority());
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                null, new ByteArrayInputStream(new byte[0]));
    }

    private static WebResourceResponse response(String type, InputStream stream) {
        Map<String,String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Content-Security-Policy", "default-src 'none'; script-src 'self'; " +
                "img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' blob:; " +
                "base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
        return new WebResourceResponse(type, type.startsWith("image/") ? null : "UTF-8",
                200, "OK", headers, stream);
    }

    private final class LocalClient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (local(uri)) return !request.isForMainFrame() || !"/".equals(uri.getPath());
            if (request.isForMainFrame() && request.hasGesture() &&
                    ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()))) {
                open(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
            }
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!local(uri) || !"GET".equals(request.getMethod())) return missing();
            String path = uri.getPath();
            if (path == null || path.contains("..") || path.contains("\\") ||
                    (request.isForMainFrame() && !"/".equals(path))) return missing();
            try {
                if (path.startsWith("/incoming/")) return media.incoming(path);
                if ("/api/image".equals(path)) {
                    String key = uri.getQueryParameter("path");
                    if (key == null || !key.matches("data/images/[a-zA-Z0-9_.-]+") ||
                            key.contains("..")) return missing();
                    String encoded = db.read(key);
                    if (encoded == null) return missing();
                    String type = key.endsWith(".png") ? "image/png" :
                            key.endsWith(".webp") ? "image/webp" : "image/jpeg";
                    return response(type, new ByteArrayInputStream(Base64.decode(encoded, Base64.DEFAULT)));
                }
                if ("/".equals(path)) path = "/index.html";
                String mime;
                if ("/index.html".equals(path)) mime = "text/html";
                else if (path.endsWith(".js")) mime = "text/javascript";
                else if (path.endsWith(".css")) mime = "text/css";
                else if (path.endsWith(".svg")) mime = "image/svg+xml";
                else if (path.endsWith(".png")) mime = "image/png";
                else if (path.endsWith(".webp")) mime = "image/webp";
                else return missing();
                return response(mime, getAssets().open(path.substring(1)));
            } catch (IOException | RuntimeException error) {
                return missing();
            }
        }
    }

    private void open(Intent intent) {
        try {
            startActivity(intent);
        } catch (RuntimeException error) {
            Toast.makeText(this, "没有可打开的应用", Toast.LENGTH_SHORT).show();
        }
    }

    private final class Bridge {
        @JavascriptInterface public String read(String path) { return db.read(path); }
        @JavascriptInterface public String list(String dir) { return db.list(dir); }
        @JavascriptInterface public boolean commit(String changes) {
            try {
                db.commit(changes);
                return true;
            } catch (Exception error) {
                return false;
            }
        }
        @JavascriptInterface public String sha256(String encoded) {
            try {
                byte[] digest = MessageDigest.getInstance("SHA-256")
                        .digest(Base64.decode(encoded, Base64.DEFAULT));
                StringBuilder result = new StringBuilder(64);
                for (byte b : digest) result.append(Integer.toHexString((b & 255) + 256).substring(1));
                return result.toString();
            } catch (Exception error) {
                return "";
            }
        }
        @JavascriptInterface public String takeShares() { return media.takeShares(); }
        @JavascriptInterface public void exportBackup(String filename, String text) {
            runOnUiThread(() -> media.exportBackup(filename, text));
        }
        @JavascriptInterface public void requestVision(String url, String options, String id) {
            vision.execute(() -> {
                String script = Vision.request(url, options, id);
                runOnUiThread(() -> {
                    if (!isDestroyed()) web.evaluateJavascript(script, null);
                });
            });
        }
        @JavascriptInterface public void keepAwake(boolean enabled) {
            runOnUiThread(() -> {
                int flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
                if (enabled) getWindow().addFlags(flag);
                else getWindow().clearFlags(flag);
            });
        }
        @JavascriptInterface public void copyText(String text) {
            runOnUiThread(() -> getSystemService(ClipboardManager.class)
                    .setPrimaryClip(ClipData.newPlainText("小厨房", text)));
        }
        @JavascriptInterface public void shareText(String text) {
            runOnUiThread(() -> open(Intent.createChooser(new Intent(Intent.ACTION_SEND)
                    .setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), "分享菜谱")));
        }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        media.receive(intent);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent intent) {
        super.onActivityResult(requestCode, resultCode, intent);
        media.result(requestCode, resultCode, intent);
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("window.androidBack?.() || false", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    @Override protected void onDestroy() {
        media.destroy();
        vision.shutdownNow();
        web.removeJavascriptInterface("KitchenNative");
        web.destroy();
        db.close();
        super.onDestroy();
    }
}
