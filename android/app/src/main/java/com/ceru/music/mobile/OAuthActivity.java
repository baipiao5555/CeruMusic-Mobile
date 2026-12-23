package com.ceru.music.mobile;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

/** Reliable in-app OAuth page. Some Android browsers block custom-scheme callbacks. */
public class OAuthActivity extends AppCompatActivity {
    private WebView webView;
    private TextView status;
    private String authUrl;
    private boolean completed;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        authUrl = getIntent().getStringExtra("url");
        if (authUrl == null || authUrl.isEmpty()) {
            setResult(RESULT_CANCELED);
            finish();
            return;
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.WHITE);

        LinearLayout bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(Color.rgb(247, 250, 248));
        TextView back = new TextView(this);
        back.setText("\u2039");
        back.setTextSize(30);
        back.setGravity(Gravity.CENTER);
        back.setTextColor(Color.rgb(40, 64, 52));
        back.setOnClickListener(v -> { setResult(RESULT_CANCELED); finish(); });
        TextView title = new TextView(this);
        title.setText("登录澜音");
        title.setTextSize(17);
        title.setGravity(Gravity.CENTER);
        title.setTextColor(Color.rgb(24, 45, 34));
        TextView browser = new TextView(this);
        browser.setText("浏览器");
        browser.setTextSize(13);
        browser.setGravity(Gravity.CENTER);
        browser.setTextColor(Color.rgb(8, 123, 87));
        browser.setOnClickListener(v -> openInBrowser());
        bar.addView(back, new LinearLayout.LayoutParams(dp(56), ViewGroup.LayoutParams.MATCH_PARENT));
        bar.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));
        bar.addView(browser, new LinearLayout.LayoutParams(dp(72), ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(56)));

        FrameLayout body = new FrameLayout(this);
        webView = new WebView(this);
        webView.setBackgroundColor(Color.WHITE);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setDatabaseEnabled(true);
        webView.getSettings().setJavaScriptCanOpenWindowsAutomatically(true);
        webView.getSettings().setLoadsImagesAutomatically(true);
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setAllowContentAccess(false);
        webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);
        webView.setWebViewClient(new WebViewClient() {
            private boolean handle(Uri uri) {
                if (uri == null) return false;
                String path = uri.getPath();
                boolean supportedPath = "/callback".equals(path) || "/callback/".equals(path);
                if ("cerumusic".equalsIgnoreCase(uri.getScheme())
                        && ("login".equalsIgnoreCase(uri.getHost()) || "logout".equalsIgnoreCase(uri.getHost()))
                        && supportedPath) {
                    if (completed) return true;
                    completed = true;
                    ExternalPlugin.saveAuthCallback(getApplicationContext(), uri.toString());
                    setResult(RESULT_OK, new Intent().setData(uri));
                    finish();
                    return true;
                }
                return false;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                if (handle(Uri.parse(url))) return;
                showStatus("正在加载登录页…");
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!completed) hideStatus();
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handle(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handle(Uri.parse(url));
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (!request.isForMainFrame()) return;
                // Some OEM WebViews do not call shouldOverrideUrlLoading for a
                // redirect to a custom scheme and only report it as a load error.
                if (!handle(request.getUrl())) showLoadError();
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                if (!handle(failingUrl == null ? null : Uri.parse(failingUrl))) showLoadError();
            }
        });
        body.addView(webView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        status = new TextView(this);
        status.setTextSize(13);
        status.setTextColor(Color.rgb(55, 72, 66));
        status.setGravity(Gravity.CENTER);
        status.setPadding(dp(18), dp(12), dp(18), dp(12));
        GradientDrawable bubble = new GradientDrawable();
        bubble.setColor(Color.rgb(244, 250, 247));
        bubble.setCornerRadius(dp(14));
        status.setBackground(bubble);
        status.setOnClickListener(v -> {
            showStatus("正在重新加载登录页…");
            webView.reload();
        });
        FrameLayout.LayoutParams statusParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        statusParams.setMargins(dp(24), 0, dp(24), 0);
        body.addView(status, statusParams);
        root.addView(body, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(root);
        webView.loadUrl(authUrl);
    }

    @Override
    public void onBackPressed() {
        setResult(RESULT_CANCELED);
        super.onBackPressed();
    }

    private void showStatus(String message) {
        if (status == null) return;
        status.setText(message);
        status.setVisibility(View.VISIBLE);
    }

    private void hideStatus() {
        if (status != null) status.setVisibility(View.GONE);
    }

    private void showLoadError() {
        showStatus("登录页加载失败\n点此重试，或改用右上角系统浏览器");
    }

    private void openInBrowser() {
        if (authUrl == null || authUrl.isEmpty()) return;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(authUrl));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
            setResult(RESULT_CANCELED);
            finish();
        } catch (ActivityNotFoundException error) {
            showStatus("没有可用的系统浏览器\n请更新系统 WebView 后重试");
        } catch (Exception error) {
            showStatus("无法打开系统浏览器\n" + (error.getMessage() == null ? "" : error.getMessage()));
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
