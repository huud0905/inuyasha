package com.inuyasha.nativecpp;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Asynchronous Android APK self-updater for InuYasha Pure C++ Native Client.
 *
 * Flow:
 *  1. Waits a few seconds after launch so startup/OpenGL init is never affected.
 *  2. Fetches /public/native_release.json over HTTPS from several hosts in order.
 *  3. Compares android.versionCode against the installed app versionCode (upgrade-only).
 *  4. Downloads the new APK silently into cache/apk_updates/ and verifies exact 64-hex SHA-256.
 *  5. Prompts the user via a Vietnamese AlertDialog; on confirmation, requests
 *     REQUEST_INSTALL_PACKAGES permission if needed (auto-resumes in onResumeActivity)
 *     and opens Android PackageInstaller via FileProvider to update in-place.
 */
public final class ApkSelfUpdater {

    private static final String TAG = "InuYashaUpdater";
    private static final String[] MANIFEST_URLS = {
            "https://s1.khuyendaxoa.com/public/native_release.json",
            "https://play.khuyendaxoa.com/public/native_release.json",
            "https://inuyasha-server.onrender.com/public/native_release.json"
    };
    private static final String UPDATE_DIR_NAME = "apk_updates";
    private static final int INITIAL_DELAY_MS = 5000;
    private static final int MAX_MANIFEST_BYTES = 256 * 1024;
    private static final long MAX_APK_BYTES = 640L * 1024L * 1024L;
    private static final int MAX_REDIRECTS = 6;

    private static final AtomicBoolean sStarted = new AtomicBoolean(false);
    private static final AtomicBoolean sStopRequested = new AtomicBoolean(false);
    private static final AtomicInteger sGeneration = new AtomicInteger(0);
    private static volatile WeakReference<Activity> sActivityRef = new WeakReference<>(null);
    private static volatile File sPendingInstallFile = null;
    private static volatile boolean sWaitingUnknownSourcesPermission = false;

    private ApkSelfUpdater() {}

    public static void startBackgroundCheck(Activity activity) {
        if (activity == null) return;
        sActivityRef = new WeakReference<>(activity);
        sStarted.set(true);
        sStopRequested.set(false);
        final int generation = sGeneration.incrementAndGet();
        final Context appContext = activity.getApplicationContext();

        Thread worker = new Thread(() -> runUpdateCheck(appContext, generation), "InuYasha-ApkUpdater");
        worker.setDaemon(true);
        worker.start();
    }

    public static void onResumeActivity(Activity activity) {
        if (activity == null) return;
        sActivityRef = new WeakReference<>(activity);

        if (!sWaitingUnknownSourcesPermission) return;
        final File pending = sPendingInstallFile;
        if (pending == null || !pending.isFile()) {
            sWaitingUnknownSourcesPermission = false;
            sPendingInstallFile = null;
            return;
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
                activity.getPackageManager().canRequestPackageInstalls()) {
            sWaitingUnknownSourcesPermission = false;
            sPendingInstallFile = null;
            launchApkInstaller(activity, pending);
        } else {
            // User returned without enabling permission; reset flag so they aren't stuck in a loop.
            sWaitingUnknownSourcesPermission = false;
            sPendingInstallFile = null;
        }
    }

    public static void stop() {
        sStopRequested.set(true);
        sGeneration.incrementAndGet();
    }

    private static boolean isCurrentGeneration(int generation) {
        return generation == sGeneration.get() && !sStopRequested.get();
    }

    private static void runUpdateCheck(Context context, int generation) {
        try {
            // Sleep in small slices so shutdown cancels cleanly.
            for (int elapsed = 0; elapsed < INITIAL_DELAY_MS; elapsed += 250) {
                if (!isCurrentGeneration(generation)) return;
                Thread.sleep(250);
            }
            if (!isCurrentGeneration(generation)) return;

            JSONObject androidObj = null;
            for (String manifestBaseUrl : MANIFEST_URLS) {
                if (!isCurrentGeneration(generation)) return;
                String manifestUrl = manifestBaseUrl + "?t=" + System.currentTimeMillis();
                String jsonText = httpGetUtf8(manifestUrl, generation);
                if (jsonText == null || jsonText.isEmpty()) {
                    continue;
                }
                try {
                    JSONObject root = new JSONObject(jsonText);
                    androidObj = root.optJSONObject("android");
                } catch (org.json.JSONException e) {
                    continue;
                }
                if (androidObj != null) {
                    break;
                }
            }
            if (androidObj == null) {
                return;
            }

            long remoteVersionCode = androidObj.optLong("versionCode", 0L);
            String remoteVersion = androidObj.optString("version", "").trim();
            String displayVersion = androidObj.optString("displayVersion", "").trim();
            String apkUrl = androidObj.optString("apkUrl", "").trim();
            String expectedSha256 = androidObj.optString("apkSha256", "").trim().toLowerCase(Locale.US);
            String notes = androidObj.optString("notes", "").trim();

            if (remoteVersionCode <= 0L || !isHttpsUrl(apkUrl) || !isValidSha256Hex(expectedSha256)) {
                return;
            }

            long localVersionCode = getInstalledVersionCode(context);
            if (localVersionCode <= 0L || remoteVersionCode <= localVersionCode) {
                return;
            }

            File updateDir = new File(context.getCacheDir(), UPDATE_DIR_NAME);
            if (!updateDir.exists() && !updateDir.mkdirs()) {
                return;
            }

            String targetName = "inuyasha_update_" + remoteVersionCode + ".apk";
            File finalApk = new File(updateDir, targetName);
            File partApk = new File(updateDir, targetName + ".part." + generation);
            cleanupOldUpdateFiles(updateDir, targetName);

            boolean alreadyVerified = false;
            if (finalApk.isFile()) {
                String existingHash = computeSha256Hex(finalApk, generation);
                if (!isCurrentGeneration(generation)) return;
                if (expectedSha256.equals(existingHash)) {
                    alreadyVerified = true;
                } else {
                    //noinspection ResultOfMethodCallIgnored
                    finalApk.delete();
                }
            }

            if (!alreadyVerified) {
                if (!isCurrentGeneration(generation) || !downloadFile(apkUrl, partApk, generation) ||
                        !isCurrentGeneration(generation)) {
                    //noinspection ResultOfMethodCallIgnored
                    partApk.delete();
                    return;
                }
                String actualHash = computeSha256Hex(partApk, generation);
                if (!isCurrentGeneration(generation) || !expectedSha256.equals(actualHash)) {
                    Log.w(TAG, "APK SHA-256 mismatch or superseded; discarding download");
                    //noinspection ResultOfMethodCallIgnored
                    partApk.delete();
                    return;
                }
                if (finalApk.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    finalApk.delete();
                }
                if (!partApk.renameTo(finalApk)) {
                    //noinspection ResultOfMethodCallIgnored
                    partApk.delete();
                    return;
                }
            }

            if (!isCurrentGeneration(generation)) return;

            final String shownVersion = !displayVersion.isEmpty()
                    ? displayVersion
                    : (!remoteVersion.isEmpty() ? remoteVersion : String.valueOf(remoteVersionCode));
            if (!isCurrentGeneration(generation)) return;
            showUpdatePrompt(shownVersion, remoteVersionCode, notes, finalApk);
        } catch (Throwable t) {
            Log.w(TAG, "Background APK update check skipped: " + t.getMessage());
        }
    }

    private static void showUpdatePrompt(
            final String shownVersion,
            final long remoteVersionCode,
            final String notes,
            final File apkFile) {
        final Activity activity = sActivityRef.get();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            return;
        }

        activity.runOnUiThread(() -> {
            if (activity.isFinishing() || activity.isDestroyed()) return;
            try {
                StringBuilder body = new StringBuilder();
                body.append("\u0110\u00e3 t\u1ea3i s\u1eb5n phi\u00ean b\u1ea3n m\u1edbi InuYasha v")
                        .append(shownVersion)
                        .append(" (build ")
                        .append(remoteVersionCode)
                        .append(").");
                if (notes != null && !notes.isEmpty()) {
                    body.append("\n\nN\u1ed9i dung c\u1eadp nh\u1eadt:\n").append(notes);
                }
                body.append("\n\nB\u1ea5m \"C\u1eadp nh\u1eadt ngay\" \u0111\u1ec3 c\u00e0i \u0111\u1eb7t \u0111\u00e8 l\u00ean b\u1ea3n hi\u1ec7n t\u1ea1i (gi\u1eef nguy\u00ean to\u00e0n b\u1ed9 d\u1eef li\u1ec7u).");

                AlertDialog dialog = new AlertDialog.Builder(
                        activity, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                        .setTitle("InuYasha - C\u1eadp nh\u1eadt phi\u00ean b\u1ea3n m\u1edbi")
                        .setMessage(body.toString())
                        .setCancelable(true)
                        .setPositiveButton("C\u1eadp nh\u1eadt ngay", (d, which) -> beginInstallFlow(activity, apkFile))
                        .setNegativeButton("\u0110\u1ec3 sau", null)
                        .create();
                dialog.show();
            } catch (Throwable t) {
                Log.e(TAG, "Failed to display update prompt: " + t.getMessage());
            }
        });
    }

    private static void beginInstallFlow(Activity activity, File apkFile) {
        if (activity == null || apkFile == null || !apkFile.isFile()) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                    !activity.getPackageManager().canRequestPackageInstalls()) {
                sPendingInstallFile = apkFile;
                sWaitingUnknownSourcesPermission = true;
                Toast.makeText(
                        activity,
                        "Vui l\u00f2ng b\u1eadt cho ph\u00e9p c\u00e0i \u0111\u1eb7t t\u1eeb \u1ee9ng d\u1ee5ng n\u00e0y, sau \u0111\u00f3 quay l\u1ea1i game.",
                        Toast.LENGTH_LONG).show();
                Intent settingsIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName()));
                settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(settingsIntent);
                return;
            }
            launchApkInstaller(activity, apkFile);
        } catch (Throwable t) {
            Log.e(TAG, "beginInstallFlow failed: " + t.getMessage());
            Toast.makeText(
                    activity,
                    "Kh\u00f4ng th\u1ec3 m\u1edf tr\u00ecnh c\u00e0i \u0111\u1eb7t APK.",
                    Toast.LENGTH_SHORT).show();
        }
    }

    private static void launchApkInstaller(Activity activity, File apkFile) {
        if (activity == null || apkFile == null || !apkFile.isFile()) return;
        try {
            Uri apkUri;
            Intent intent = new Intent(Intent.ACTION_VIEW);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                apkUri = FileProvider.getUriForFile(
                        activity,
                        activity.getPackageName() + ".fileprovider",
                        apkFile);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } else {
                apkUri = Uri.fromFile(apkFile);
            }
            intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(intent);
        } catch (Throwable t) {
            Log.e(TAG, "launchApkInstaller failed: " + t.getMessage());
            Toast.makeText(
                    activity,
                    "Kh\u00f4ng th\u1ec3 m\u1edf tr\u00ecnh c\u00e0i \u0111\u1eb7t APK.",
                    Toast.LENGTH_SHORT).show();
        }
    }

    private static long getInstalledVersionCode(Context context) {
        try {
            PackageManager pm = context.getPackageManager();
            PackageInfo pi = pm.getPackageInfo(context.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return pi.getLongVersionCode();
            }
            //noinspection deprecation
            return pi.versionCode;
        } catch (Throwable t) {
            return 0L;
        }
    }

    private static boolean isHttpsUrl(String url) {
        return url != null && url.length() > 8 &&
                url.substring(0, 8).equalsIgnoreCase("https://");
    }

    private static boolean isValidSha256Hex(String s) {
        if (s == null || s.length() != 64) return false;
        for (int i = 0; i < 64; i++) {
            char c = s.charAt(i);
            boolean hex = (c >= '0' && c <= '9') ||
                    (c >= 'a' && c <= 'f') ||
                    (c >= 'A' && c <= 'F');
            if (!hex) return false;
        }
        return true;
    }

    private static void cleanupOldUpdateFiles(File updateDir, String keepName) {
        File[] files = updateDir.listFiles();
        if (files == null) return;
        String keepPart = keepName + ".part";
        for (File f : files) {
            String name = f.getName();
            if (!name.equals(keepName) && !name.equals(keepPart)) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }
    }

    private static HttpURLConnection openHttpsFollowingRedirects(String initialUrl, int readTimeoutMs, int generation)
            throws Exception {
        String currentUrl = initialUrl;
        for (int redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
            if (!isHttpsUrl(currentUrl) || !isCurrentGeneration(generation)) {
                return null;
            }
            HttpURLConnection conn = (HttpURLConnection) new URL(currentUrl).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(readTimeoutMs);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("User-Agent", "InuYashaNativeUpdater-Android/1.0");
            conn.setRequestProperty("Cache-Control", "no-cache");
            conn.setRequestProperty("Pragma", "no-cache");

            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM ||
                    code == HttpURLConnection.HTTP_MOVED_TEMP ||
                    code == HttpURLConnection.HTTP_SEE_OTHER ||
                    code == 307 || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.isEmpty()) return null;
                URL next = new URL(new URL(currentUrl), location);
                currentUrl = next.toString();
                continue;
            }
            if (code != HttpURLConnection.HTTP_OK) {
                conn.disconnect();
                return null;
            }
            return conn;
        }
        return null;
    }

    private static String httpGetUtf8(String url, int generation) {
        HttpURLConnection conn = null;
        try {
            conn = openHttpsFollowingRedirects(url, 20000, generation);
            if (conn == null) return null;
            try (InputStream in = new BufferedInputStream(conn.getInputStream());
                 ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buf = new byte[8192];
                int total = 0;
                int n;
                while ((n = in.read(buf)) != -1) {
                    if (!isCurrentGeneration(generation)) return null;
                    total += n;
                    if (total > MAX_MANIFEST_BYTES) return null;
                    out.write(buf, 0, n);
                }
                return new String(out.toByteArray(), StandardCharsets.UTF_8);
            }
        } catch (Throwable t) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static boolean downloadFile(String url, File destPart, int generation) {
        HttpURLConnection conn = null;
        try {
            conn = openHttpsFollowingRedirects(url, 60000, generation);
            if (conn == null) return false;
            try (InputStream in = new BufferedInputStream(conn.getInputStream());
                 FileOutputStream out = new FileOutputStream(destPart)) {
                byte[] buf = new byte[64 * 1024];
                long total = 0L;
                int n;
                while ((n = in.read(buf)) != -1) {
                    if (!isCurrentGeneration(generation)) return false;
                    total += n;
                    if (total > MAX_APK_BYTES) return false;
                    out.write(buf, 0, n);
                }
                out.flush();
                return total > 0L;
            }
        } catch (Throwable t) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String computeSha256Hex(File file, int generation) {
        try (InputStream in = new BufferedInputStream(new FileInputStream(file))) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) != -1) {
                if (!isCurrentGeneration(generation)) return null;
                md.update(buf, 0, n);
            }
            byte[] digest = md.digest();
            char[] hexChars = "0123456789abcdef".toCharArray();
            char[] out = new char[digest.length * 2];
            for (int i = 0; i < digest.length; i++) {
                int v = digest[i] & 0xFF;
                out[i * 2] = hexChars[v >>> 4];
                out[i * 2 + 1] = hexChars[v & 0x0F];
            }
            return new String(out);
        } catch (Throwable t) {
            return null;
        }
    }
}
