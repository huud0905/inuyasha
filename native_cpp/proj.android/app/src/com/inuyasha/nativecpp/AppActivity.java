package com.inuyasha.nativecpp;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.Log;
import android.view.View;
import android.view.WindowManager;
import android.widget.Toast;

import dev.axmol.lib.AxmolActivity;

import java.io.File;
import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

public class AppActivity extends AxmolActivity {

    static {
        // Preload shared native libraries explicitly for Android emulators (MuMu, LDPlayer, BlueStacks)
        for (String lib : new String[]{"c++_shared", "plainlua", "openal"}) {
            try {
                System.loadLibrary(lib);
            } catch (Throwable ignored) {
            }
        }
    }

    private static final String TAG = "InuYasha";
    private static final String PREFS_NAME = "InuYashaPrefs";
    private static final String KEY_DEVICE_UUID = "device_uuid";

    private static volatile WeakReference<AppActivity> sInstance = new WeakReference<>(null);

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.setEnableVirtualButton(false);
        super.onCreate(savedInstanceState);
        if (!isTaskRoot()) {
            return;
        }
        sInstance = new WeakReference<>(this);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setupImmersiveMode();
        ApkSelfUpdater.startBackgroundCheck(this);
    }

    @Override
    protected void onResume() {
        super.onResume();
        ApkSelfUpdater.onResumeActivity(this);
    }

    @Override
    protected void onDestroy() {
        ApkSelfUpdater.stop();
        AppActivity current = sInstance.get();
        if (current == this) {
            sInstance.clear();
        }
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            setupImmersiveMode();
        }
    }

    private void setupImmersiveMode() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && getWindow() != null) {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                lp.layoutInDisplayCutoutMode =
                        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                getWindow().setAttributes(lp);
            }
            View decorView = getWindow() != null ? getWindow().getDecorView() : null;
            if (decorView != null) {
                int uiOptions = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
                decorView.setSystemUiVisibility(uiOptions);
            }
        } catch (Throwable ignored) {
        }
    }

    private static Activity getActivitySafe() {
        return sInstance.get();
    }

    private static Context getContextSafe() {
        Activity act = getActivitySafe();
        if (act != null) {
            return act.getApplicationContext();
        }
        return AxmolActivity.getContext();
    }

    private static boolean postToUi(Runnable r) {
        Activity act = getActivitySafe();
        if (act != null && !act.isFinishing()) {
            act.runOnUiThread(r);
            return true;
        }
        return false;
    }

    // ==================== Static JNI Helper Methods ====================

    public static String getWritableRootPath() {
        Context context = getContextSafe();
        if (context == null) return "";
        File dir = new File(context.getFilesDir(), "InuYasha");
        if (!dir.exists() && !dir.mkdirs()) {
            Log.e(TAG, "Failed to create writable dir: " + dir.getAbsolutePath());
            return "";
        }
        if (!dir.isDirectory()) {
            Log.e(TAG, "Writable path is not a directory: " + dir.getAbsolutePath());
            return "";
        }
        String abs = dir.getAbsolutePath();
        return abs.endsWith("/") ? abs : (abs + "/");
    }

    public static String getDeviceUUID() {
        Context context = getContextSafe();
        if (context == null) return "android-unknown";
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String uuid = prefs.getString(KEY_DEVICE_UUID, null);
        if (uuid == null || uuid.isEmpty()) {
            String androidId = Settings.Secure.getString(
                    context.getContentResolver(), Settings.Secure.ANDROID_ID);
            if (androidId == null || "9774d56d682e549c".equals(androidId) || androidId.length() < 16) {
                uuid = UUID.randomUUID().toString();
            } else {
                uuid = UUID.nameUUIDFromBytes(androidId.getBytes(StandardCharsets.UTF_8)).toString();
            }
            prefs.edit().putString(KEY_DEVICE_UUID, uuid).apply();
        }
        return uuid;
    }

    public static String getOSVersion() {
        return Build.VERSION.RELEASE != null ? Build.VERSION.RELEASE : "unknown";
    }

    public static boolean openUrl(final String url) {
        if (url == null || url.isEmpty()) return false;
        final Uri parsed = Uri.parse(url);
        final String scheme = parsed != null ? parsed.getScheme() : null;
        if (scheme == null ||
                (!"https".equalsIgnoreCase(scheme) &&
                 !"http".equalsIgnoreCase(scheme) &&
                 !"mailto".equalsIgnoreCase(scheme))) {
            Log.w(TAG, "openUrl blocked unsupported scheme: " + url);
            return false;
        }
        return postToUi(() -> {
            Context context = getContextSafe();
            if (context == null) return;
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, parsed);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
            } catch (Exception e) {
                Log.e(TAG, "openUrl failed: " + e.getMessage());
            }
        });
    }

    public static boolean copyWords(final String text) {
        if (text == null) return false;
        return postToUi(() -> {
            Context context = getContextSafe();
            if (context == null) return;
            try {
                ClipboardManager clipboard =
                        (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
                if (clipboard != null) {
                    clipboard.setPrimaryClip(ClipData.newPlainText("InuYasha", text));
                    Toast.makeText(context, "Da sao chep", Toast.LENGTH_SHORT).show();
                }
            } catch (Exception e) {
                Log.e(TAG, "copyWords failed: " + e.getMessage());
            }
        });
    }

    public static boolean isLowMemory() {
        Context context = getContextSafe();
        if (context == null) return false;
        ActivityManager am = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
        if (am == null) return false;
        ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
        am.getMemoryInfo(mi);
        return mi.lowMemory || (mi.totalMem > 0 && mi.totalMem < 2L * 1024L * 1024L * 1024L);
    }

    public static void showToast(final String msg) {
        postToUi(() -> {
            Context context = getContextSafe();
            if (context != null && msg != null) {
                Toast.makeText(context, msg, Toast.LENGTH_SHORT).show();
            }
        });
    }

    public static boolean shareText(final String text) {
        return postToUi(() -> {
            Context context = getContextSafe();
            if (context == null) return;
            try {
                Intent sendIntent = new Intent(Intent.ACTION_SEND);
                sendIntent.putExtra(Intent.EXTRA_TEXT, text != null ? text : "");
                sendIntent.setType("text/plain");
                Intent chooser = Intent.createChooser(sendIntent, "Share");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(chooser);
            } catch (Exception e) {
                Log.e(TAG, "shareText failed: " + e.getMessage());
            }
        });
    }
}
