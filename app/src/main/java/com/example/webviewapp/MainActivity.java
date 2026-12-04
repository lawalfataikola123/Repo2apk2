package com.example.webviewapp;

import android.graphics.Color;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.content.Intent;
import android.content.Context;
import android.content.BroadcastReceiver;
import android.content.IntentFilter;
import android.app.DownloadManager;
import android.database.Cursor;
import android.os.Build;
import android.provider.Settings;
import android.content.pm.PackageManager;
import androidx.core.content.FileProvider;
import android.net.Uri;
import androidx.appcompat.app.AlertDialog;
import org.json.JSONArray;
import org.json.JSONObject;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.util.TypedValue;

import androidx.appcompat.app.AppCompatActivity;

import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdLoader;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.VideoOptions;
import com.google.android.gms.ads.nativead.MediaView;
import com.google.android.gms.ads.nativead.NativeAd;
import com.google.android.gms.ads.nativead.NativeAdOptions;
import com.google.android.gms.ads.nativead.NativeAdView;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback;
import com.google.android.gms.ads.rewarded.RewardedAd;
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback;
import com.google.android.gms.ads.rewarded.ServerSideVerificationOptions;
import com.google.android.gms.ads.rewardedinterstitial.RewardedInterstitialAd;
import com.google.android.gms.ads.rewardedinterstitial.RewardedInterstitialAdLoadCallback;

public class MainActivity extends AppCompatActivity {
    private static final String SITE_URL = "https://lawalfataikola123.github.io/Repo2apk2/";
    private static final String SITE_HOST = "lawalfataikola123.github.io";
    private static final String BANNER_ID = "ca-app-pub-1436409572574003/8940839875";
    private static final String INTERSTITIAL_ID = "ca-app-pub-1436409572574003/6598194677";
    private static final String REWARDED_INTERSTITIAL_ID = "ca-app-pub-1436409572574003/9555530503";
    private static final String NATIVE_ID = "ca-app-pub-1436409572574003/6407010026";
    private static final String REWARDED_ID = "ca-app-pub-1436409572574003/6406622982";

    private WebView webView;
    private AdView bannerAd;
    private FrameLayout bannerAdSlot;
    private FrameLayout nativeAdSlot;
    private InterstitialAd interstitialAd;
    private boolean adFree = false;
    private long lastInterstitialAt = 0L;
    private NativeAd currentNativeAd;
    private TextView adDiagnostics;
    private boolean adDiagnosticDialogShown = false;
    private final ExecutorService updateExecutor = Executors.newSingleThreadExecutor();
    private static final int INSTALL_PERMISSION_REQUEST = 7301;
    private long pendingDownloadId = -1L;
    private android.net.Uri pendingApkUri;
    private boolean downloadReceiverRegistered = false;
    private final BroadcastReceiver downloadReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())
                    && intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L) == pendingDownloadId) {
                handleUpdateDownloadComplete();
            }
        }
    };
    private static final String RELEASES_API = "https://api.github.com/repos/lawalfataikola123/Repo2apk2/releases?per_page=20";

    private void showAdStatus(String message) {
        android.util.Log.w("Repo2APK-AdMob", message);
        runOnUiThread(() -> {
            if (adDiagnostics != null) {
                adDiagnostics.setText("AdMob: " + message);
                adDiagnostics.setVisibility(View.VISIBLE);
            }
            if (message != null && message.toLowerCase(java.util.Locale.US).contains("failed:")
                    && !adDiagnosticDialogShown && !isFinishing() && !isDestroyed()) {
                adDiagnosticDialogShown = true;
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("Repo2APK ad loading problem")
                        .setMessage(message + "\n\nThis diagnostic helps identify why AdMob is not showing ads. Please note the error code and message.")
                        .setPositiveButton("OK", (dialog, which) -> dialog.dismiss())
                        .setOnDismissListener(dialog -> adDiagnosticDialogShown = false)
                        .show();
            }
        });
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.WHITE);

        bannerAdSlot = new FrameLayout(this);
        bannerAdSlot.setVisibility(View.GONE);
        root.addView(bannerAdSlot, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50)));

        webView = new WebView(this);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setAllowFileAccess(false);
        webView.setWebChromeClient(new WebChromeClient());
        // Register the Android bridge BEFORE the first page load. Adding it from
        // onPageStarted is too late for the current document's JavaScript context.
        webView.addJavascriptInterface(new Repo2APKBridge(), "Repo2APKAds");
        webView.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                // The web page's top placeholder is replaced by the native AdMob banner.
                view.evaluateJavascript(
                        "var topAd=document.getElementById('adTop');if(topAd){topAd.style.display='none';}",
                        null);
            }
        });

        adDiagnostics = new TextView(this);
        adDiagnostics.setTextColor(Color.DKGRAY);
        adDiagnostics.setTextSize(10);
        adDiagnostics.setPadding(dp(8), dp(4), dp(8), dp(4));
        adDiagnostics.setText("AdMob: initializing...");
        root.addView(adDiagnostics, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        root.addView(webView, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        nativeAdSlot = new FrameLayout(this);
        root.addView(nativeAdSlot, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        setContentView(root);

        MobileAds.initialize(this, initializationStatus -> {
            showAdStatus("SDK initialized; requesting ads.");
            loadBanner();
            loadNativeAd();
            loadInterstitial();
        });
        IntentFilter downloadFilter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        androidx.core.content.ContextCompat.registerReceiver(this, downloadReceiver, downloadFilter,
                androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED);
        downloadReceiverRegistered = true;
        webView.loadUrl(SITE_URL);
        checkForAppUpdate();
    }


    // Checks GitHub Releases for a newer signed APK. The user chooses when to install it.
    private void checkForAppUpdate() {
        updateExecutor.execute(() -> {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(RELEASES_API).openConnection();
                connection.setRequestMethod("GET");
                connection.setConnectTimeout(10000);
                connection.setReadTimeout(15000);
                connection.setRequestProperty("Accept", "application/vnd.github+json");
                connection.setRequestProperty("User-Agent", "Repo2APK-Android");
                if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) return;

                StringBuilder response = new StringBuilder();
                try (java.io.BufferedReader reader = new java.io.BufferedReader(
                        new java.io.InputStreamReader(connection.getInputStream(), java.nio.charset.StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) response.append(line);
                }

                JSONArray releases = new JSONArray(response.toString());
                int currentVersionCode = BuildConfig.VERSION_CODE;
                for (int i = 0; i < releases.length(); i++) {
                    JSONObject release = releases.getJSONObject(i);
                    if (release.optBoolean("draft", false)) continue;
                    String body = release.optString("body", "");
                    Matcher codeMatcher = Pattern.compile("(?im)^\\s*Version code:\\s*(\\d+)\\s*$").matcher(body);
                    if (!codeMatcher.find()) continue;
                    int latestVersionCode = Integer.parseInt(codeMatcher.group(1));
                    if (latestVersionCode <= currentVersionCode) continue;

                    String versionName = "new version";
                    Matcher nameMatcher = Pattern.compile("(?im)^\\s*Version:\\s*([^\\r\\n]+)").matcher(body);
                    if (nameMatcher.find()) versionName = nameMatcher.group(1).trim();

                    JSONArray assets = release.optJSONArray("assets");
                    if (assets == null) continue;
                    String apkUrl = null;
                    for (int a = 0; a < assets.length(); a++) {
                        JSONObject asset = assets.getJSONObject(a);
                        if ("Repo2APK.apk".equalsIgnoreCase(asset.optString("name"))) {
                            apkUrl = asset.optString("browser_download_url", null);
                            break;
                        }
                    }
                    if (apkUrl == null || apkUrl.isEmpty()) continue;

                    final String updateUrl = apkUrl;
                    final String updateVersion = versionName;
                    runOnUiThread(() -> showUpdateDialog(updateVersion, updateUrl));
                    break;
                }
            } catch (Exception error) {
                android.util.Log.w("Repo2APK-Update", "Update check failed: " + error.getMessage());
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    private void showUpdateDialog(String versionName, String apkUrl) {
        if (isFinishing() || isDestroyed()) return;
        new AlertDialog.Builder(this)
                .setTitle("Repo2APK update available")
                .setMessage("Version " + versionName + " is available. Update now to get the latest improvements.")
                .setCancelable(true)
                .setNegativeButton("Later", (dialog, which) -> dialog.dismiss())
                .setPositiveButton("Update now", (dialog, which) -> {
                    downloadAndInstallUpdate(apkUrl);
                })
                .show();
    }


    private void downloadAndInstallUpdate(String apkUrl) {
        try {
            DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            if (manager == null) throw new IllegalStateException("Download service unavailable");
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(apkUrl));
            request.setTitle("Repo2APK update");
            request.setDescription("Downloading the latest Repo2APK version");
            request.setMimeType("application/vnd.android.package-archive");
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalFilesDir(this, android.os.Environment.DIRECTORY_DOWNLOADS, "Repo2APK-update.apk");
            pendingDownloadId = manager.enqueue(request);
            new AlertDialog.Builder(this)
                    .setTitle("Downloading update")
                    .setMessage("Repo2APK is downloading the update. Android will ask you to confirm installation when the download finishes.")
                    .setPositiveButton("OK", null)
                    .show();
        } catch (Exception error) {
            android.util.Log.e("Repo2APK-Update", "Update download could not start", error);
            new AlertDialog.Builder(this).setTitle("Download failed")
                    .setMessage("The update could not be downloaded. Please try again.")
                    .setPositiveButton("OK", null).show();
        }
    }

    private void handleUpdateDownloadComplete() {
        DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        if (manager == null || pendingDownloadId < 0) return;
        DownloadManager.Query query = new DownloadManager.Query().setFilterById(pendingDownloadId);
        try (Cursor cursor = manager.query(query)) {
            if (cursor == null || !cursor.moveToFirst()) return;
            int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            if (status != DownloadManager.STATUS_SUCCESSFUL) {
                new AlertDialog.Builder(this).setTitle("Update download failed")
                        .setMessage("The APK could not be downloaded. Check your internet connection and try again.")
                        .setPositiveButton("OK", null).show();
                return;
            }
            Uri downloadedUri = manager.getUriForDownloadedFile(pendingDownloadId);
            if (downloadedUri == null) return;
            java.io.File apkFile = new java.io.File(getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS), "Repo2APK-update.apk");
            pendingApkUri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", apkFile);
            launchUpdateInstaller();
        } catch (Exception error) {
            android.util.Log.e("Repo2APK-Update", "Could not prepare downloaded update", error);
        }
    }

    private void launchUpdateInstaller() {
        if (pendingApkUri == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
            Intent permissionIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getPackageName()));
            startActivityForResult(permissionIntent, INSTALL_PERMISSION_REQUEST);
            return;
        }
        Intent installIntent = new Intent(Intent.ACTION_VIEW);
        installIntent.setDataAndType(pendingApkUri, "application/vnd.android.package-archive");
        installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(installIntent);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == INSTALL_PERMISSION_REQUEST) launchUpdateInstaller();
    }

    private int dp(float value) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP,
                value, getResources().getDisplayMetrics());
    }

    private void loadBanner() {
        if (bannerAd != null) return;
        bannerAd = new AdView(this);
        bannerAd.setAdUnitId(BANNER_ID);
        bannerAd.setAdSize(AdSize.BANNER);
        bannerAd.setAdListener(new AdListener() {
            @Override public void onAdLoaded() {
                showAdStatus("Banner loaded.");
                if (bannerAd.getParent() == null) {
                    bannerAdSlot.addView(bannerAd, new FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT, dp(50)));
                }
                bannerAdSlot.setVisibility(adFree ? View.GONE : View.VISIBLE);
                bannerAd.setVisibility(adFree ? View.GONE : View.VISIBLE);
            }
            @Override public void onAdFailedToLoad(LoadAdError error) {
                showAdStatus("Banner failed: code=" + error.getCode() + ", domain=" + error.getDomain() + ", " + error.getMessage());
            }
        });
        bannerAd.loadAd(new AdRequest.Builder().build());
    }

    private void loadNativeAd() {
        AdLoader loader = new AdLoader.Builder(this, NATIVE_ID)
                .forNativeAd(ad -> {
                    if (currentNativeAd != null) currentNativeAd.destroy();
                    currentNativeAd = ad;
                    showAdStatus("Native ad loaded.");
                    NativeAdView adView = createNativeAdView(ad);
                    nativeAdSlot.removeAllViews();
                    nativeAdSlot.addView(adView);
                    nativeAdSlot.setVisibility(adFree ? View.GONE : View.VISIBLE);
                })
                .withNativeAdOptions(new NativeAdOptions.Builder()
                        .setVideoOptions(new VideoOptions.Builder().setStartMuted(true).build())
                        .build())
                .withAdListener(new AdListener() {
                    @Override public void onAdFailedToLoad(LoadAdError error) {
                        showAdStatus("Native ad failed: code=" + error.getCode() + ", domain=" + error.getDomain() + ", " + error.getMessage());
                    }
                })
                .build();
        loader.loadAd(new AdRequest.Builder().build());
    }

    private NativeAdView createNativeAdView(NativeAd ad) {
        NativeAdView view = new NativeAdView(this);
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(12), dp(8), dp(12), dp(8));
        card.setBackgroundColor(Color.rgb(245, 247, 250));

        TextView adLabel = new TextView(this);
        adLabel.setText("ADVERTISEMENT");
        adLabel.setTextSize(9);
        adLabel.setTextColor(Color.DKGRAY);
        card.addView(adLabel);

        TextView headline = new TextView(this);
        headline.setTextSize(14);
        headline.setTextColor(Color.BLACK);
        headline.setMaxLines(2);
        headline.setPadding(0, dp(3), 0, dp(3));
        card.addView(headline);
        view.setHeadlineView(headline);

        MediaView media = new MediaView(this);
        card.addView(media, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(96)));
        view.setMediaView(media);

        TextView body = new TextView(this);
        body.setTextSize(12);
        body.setTextColor(Color.DKGRAY);
        body.setMaxLines(2);
        card.addView(body);
        view.setBodyView(body);

        TextView cta = new TextView(this);
        cta.setTextSize(12);
        cta.setTextColor(Color.WHITE);
        cta.setBackgroundColor(Color.rgb(0, 130, 75));
        cta.setPadding(dp(12), dp(8), dp(12), dp(8));
        LinearLayout.LayoutParams ctaParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        ctaParams.topMargin = dp(6);
        card.addView(cta, ctaParams);
        view.setCallToActionView(cta);

        view.addView(card);
        view.setNativeAd(ad);
        return view;
    }

    private void loadInterstitial() {
        InterstitialAd.load(this, INTERSTITIAL_ID, new AdRequest.Builder().build(),
                new InterstitialAdLoadCallback() {
                    @Override public void onAdLoaded(InterstitialAd ad) { interstitialAd = ad; showAdStatus("Interstitial loaded."); }
                    @Override public void onAdFailedToLoad(LoadAdError error) { interstitialAd = null; showAdStatus("Interstitial failed: code=" + error.getCode() + ", " + error.getMessage()); }
                });
    }

    private void showInterstitial() {
        long now = System.currentTimeMillis();
        if (adFree || interstitialAd == null || now - lastInterstitialAt < 180000L) return;
        InterstitialAd ad = interstitialAd;
        interstitialAd = null;
        lastInterstitialAt = now;
        ad.setFullScreenContentCallback(new com.google.android.gms.ads.FullScreenContentCallback() {
            @Override public void onAdDismissedFullScreenContent() { loadInterstitial(); }
            @Override public void onAdFailedToShowFullScreenContent(com.google.android.gms.ads.AdError error) { loadInterstitial(); }
        });
        ad.show(this);
    }

    private void loadRewarded(String sessionId, boolean useInterstitial) {
        AdRequest request = new AdRequest.Builder().build();
        ServerSideVerificationOptions ssv = new ServerSideVerificationOptions.Builder()
                .setCustomData(sessionId).build();
        if (useInterstitial) {
            RewardedInterstitialAd.load(this, REWARDED_INTERSTITIAL_ID, request,
                    new RewardedInterstitialAdLoadCallback() {
                        @Override public void onAdLoaded(RewardedInterstitialAd ad) {
                            ad.setServerSideVerificationOptions(ssv);
                            final boolean[] earned = { false };
                            ad.setFullScreenContentCallback(new com.google.android.gms.ads.FullScreenContentCallback() {
                                @Override public void onAdDismissedFullScreenContent() {
                                    if (!earned[0]) notifyRewardResult(false);
                                }
                                @Override public void onAdFailedToShowFullScreenContent(com.google.android.gms.ads.AdError error) {
                                    notifyRewardResult(false);
                                }
                            });
                            ad.show(MainActivity.this, reward -> {
                                earned[0] = true;
                                notifyRewardResult(true);
                            });
                        }
                        @Override public void onAdFailedToLoad(LoadAdError error) {
                            showAdStatus("Rewarded interstitial failed: code=" + error.getCode() + ", domain=" + error.getDomain() + ", " + error.getMessage());
                            notifyRewardResult(false);
                        }
                    });
        } else {
            RewardedAd.load(this, REWARDED_ID, request, new RewardedAdLoadCallback() {
                @Override public void onAdLoaded(RewardedAd ad) {
                    ad.setServerSideVerificationOptions(ssv);
                    final boolean[] earned = { false };
                    ad.setFullScreenContentCallback(new com.google.android.gms.ads.FullScreenContentCallback() {
                        @Override public void onAdDismissedFullScreenContent() {
                            if (!earned[0]) notifyRewardResult(false);
                        }
                        @Override public void onAdFailedToShowFullScreenContent(com.google.android.gms.ads.AdError error) {
                            notifyRewardResult(false);
                        }
                    });
                    ad.show(MainActivity.this, reward -> {
                        earned[0] = true;
                        notifyRewardResult(true);
                    });
                }
                @Override public void onAdFailedToLoad(LoadAdError error) {
                    showAdStatus("Rewarded ad failed: code=" + error.getCode() + ", domain=" + error.getDomain() + ", " + error.getMessage());
                    if (error.getCode() == 3) {
                        showAdStatus("Rewarded ad has no fill; trying the alternate rewarded-interstitial unit.");
                        loadRewarded(sessionId, true);
                    } else {
                        notifyRewardResult(false);
                    }
                }
            });
        }
    }

    private void notifyRewardResult(boolean earned) {
        if (webView == null) return;
        runOnUiThread(() -> webView.evaluateJavascript(
                "window.repo2apkRewardedAdResult && window.repo2apkRewardedAdResult(" + earned + ");",
                null));
    }

    private class Repo2APKBridge {
        @JavascriptInterface
        public void setAdFree(boolean enabled) {
            runOnUiThread(() -> {
                adFree = enabled;
                if (bannerAd != null) bannerAd.setVisibility(enabled ? View.GONE : View.VISIBLE);
                if (bannerAdSlot != null) bannerAdSlot.setVisibility(enabled ? View.GONE : (bannerAd != null && bannerAd.getParent() != null ? View.VISIBLE : View.GONE));
                if (nativeAdSlot != null) nativeAdSlot.setVisibility(enabled ? View.GONE : View.VISIBLE);
                if (!enabled && currentNativeAd == null) loadNativeAd();
            });
        }

        @JavascriptInterface
        public void showInterstitial() {
            runOnUiThread(() -> MainActivity.this.showInterstitial());
        }

        @JavascriptInterface
        public void postMessage(String sessionId) {
            if (sessionId == null || sessionId.length() < 20 || sessionId.length() > 100) {
                notifyRewardResult(false);
                return;
            }
            runOnUiThread(() -> loadRewarded(sessionId, false));
        }

        @JavascriptInterface
        public void postRewardedInterstitial(String sessionId) {
            if (sessionId == null || sessionId.length() < 20 || sessionId.length() > 100) {
                notifyRewardResult(false);
                return;
            }
            runOnUiThread(() -> loadRewarded(sessionId, true));
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (bannerAd != null) bannerAd.destroy();
        if (currentNativeAd != null) currentNativeAd.destroy();
        if (downloadReceiverRegistered) unregisterReceiver(downloadReceiver);
        updateExecutor.shutdownNow();
        if (webView != null) webView.destroy();
        super.onDestroy();
    }
}
