package app.tended.care;

import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.provider.Settings;
import android.widget.Toast;

import androidx.core.content.ContextCompat;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Native host for Tended, including the internal APK update flow. */
public class MainActivity extends BridgeActivity {
    private static final String UPDATE_API =
        "https://api.github.com/repos/homescreative3d-lang/Health-Companion-Android/releases?per_page=20";
    private static final String PREFS = "tended_internal_updates";
    private static final String PREF_DOWNLOAD_ID = "download_id";
    private static final String PREF_PENDING_URI = "pending_uri";
    private static final String PREF_LAST_CHECK = "last_check";
    private static final long CHECK_INTERVAL_MS = 12L * 60L * 60L * 1000L;
    private final ExecutorService updateExecutor = Executors.newSingleThreadExecutor();

    private final BroadcastReceiver downloadReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (!DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) return;
            long completedId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
            long expectedId = getPreferences(MODE_PRIVATE).getLong(PREF_DOWNLOAD_ID, -2L);
            if (completedId == expectedId) handleCompletedDownload(completedId);
        }
    };

    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);

        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        WindowInsetsControllerCompat bars =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(true);
        bars.setAppearanceLightNavigationBars(true);

        ContextCompat.registerReceiver(
            this, downloadReceiver,
            new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
            ContextCompat.RECEIVER_EXPORTED
        );
    }

    @Override
    protected void onResume() {
        super.onResume();
        checkForInternalUpdate();
        String pendingUri = getPreferences(MODE_PRIVATE).getString(PREF_PENDING_URI, null);
        if (pendingUri != null) launchInstaller(Uri.parse(pendingUri));
    }

    @Override
    protected void onDestroy() {
        try {
            unregisterReceiver(downloadReceiver);
        } catch (IllegalArgumentException ignored) {
            // Receiver was already unregistered by the framework.
        }
        updateExecutor.shutdown();
        super.onDestroy();
    }

    private void checkForInternalUpdate() {
        long lastCheck = getPreferences(MODE_PRIVATE).getLong(PREF_LAST_CHECK, 0L);
        if (System.currentTimeMillis() - lastCheck < CHECK_INTERVAL_MS) return;

        updateExecutor.execute(() -> {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(UPDATE_API).openConnection();
                connection.setRequestMethod("GET");
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(10000);
                connection.setRequestProperty("Accept", "application/vnd.github+json");
                connection.setRequestProperty("User-Agent", "Tended-Android-Updater");
                if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) return;

                StringBuilder body = new StringBuilder();
                try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(connection.getInputStream()))) {
                    String line;
                    while ((line = reader.readLine()) != null) body.append(line);
                }

                JSONArray releases = new JSONArray(body.toString());
                int installedCode = getInstalledVersionCode();
                int newestCode = installedCode;
                String apkUrl = null;
                for (int i = 0; i < releases.length(); i++) {
                    JSONObject release = releases.getJSONObject(i);
                    if (!release.optBoolean("prerelease", false)) continue;
                    String tag = release.optString("tag_name", "");
                    if (!tag.startsWith("internal-v")) continue;
                    int releaseCode;
                    try {
                        releaseCode = Integer.parseInt(tag.substring("internal-v".length()));
                    } catch (NumberFormatException ignored) {
                        continue;
                    }
                    if (releaseCode <= newestCode) continue;

                    JSONArray assets = release.optJSONArray("assets");
                    if (assets == null) continue;
                    for (int j = 0; j < assets.length(); j++) {
                        JSONObject asset = assets.getJSONObject(j);
                        if ("Tended-internal.apk".equals(asset.optString("name"))) {
                            newestCode = releaseCode;
                            apkUrl = asset.optString("browser_download_url", null);
                            break;
                        }
                    }
                }

                getPreferences(MODE_PRIVATE).edit()
                    .putLong(PREF_LAST_CHECK, System.currentTimeMillis()).apply();
                if (apkUrl != null && newestCode > installedCode) {
                    String updateUrl = apkUrl;
                    int updateCode = newestCode;
                    runOnUiThread(() -> showUpdatePrompt(updateCode, updateUrl));
                }
            } catch (Exception ignored) {
                // Update checks are best-effort and must never block app startup.
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    private int getInstalledVersionCode() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return info.versionCode;
        } catch (Exception ignored) {
            return 0;
        }
    }

    private void showUpdatePrompt(int versionCode, String apkUrl) {
        if (isFinishing() || isDestroyed()) return;
        new AlertDialog.Builder(this)
            .setTitle("Tended update available")
            .setMessage("A newer Tended version is ready. Download and install the update?")
            .setPositiveButton("Update", (dialog, which) -> downloadUpdate(apkUrl, versionCode))
            .setNegativeButton("Later", null)
            .show();
    }

    private void downloadUpdate(String apkUrl, int versionCode) {
        try {
            DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(apkUrl))
                .setTitle("Tended update")
                .setDescription("Downloading Tended version " + versionCode)
                .setMimeType("application/vnd.android.package-archive")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setAllowedOverMetered(true)
                .setAllowedOverRoaming(false)
                .setDestinationInExternalFilesDir(
                    this, Environment.DIRECTORY_DOWNLOADS, "Tended-update.apk"
                );
            long id = manager.enqueue(request);
            getPreferences(MODE_PRIVATE).edit()
                .putLong(PREF_DOWNLOAD_ID, id)
                .remove(PREF_PENDING_URI)
                .apply();
            Toast.makeText(this, "Tended update is downloading.", Toast.LENGTH_SHORT).show();
        } catch (Exception error) {
            Toast.makeText(this, "Could not start the update download.", Toast.LENGTH_LONG).show();
        }
    }

    private void handleCompletedDownload(long downloadId) {
        DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        DownloadManager.Query query = new DownloadManager.Query().setFilterById(downloadId);
        try (android.database.Cursor cursor = manager.query(query)) {
            if (cursor == null || !cursor.moveToFirst()) return;
            int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            if (status != DownloadManager.STATUS_SUCCESSFUL) {
                getPreferences(MODE_PRIVATE).edit().remove(PREF_DOWNLOAD_ID).apply();
                Toast.makeText(this, "Tended update download failed. Please try again.", Toast.LENGTH_LONG).show();
                return;
            }
        }
        Uri apkUri = manager.getUriForDownloadedFile(downloadId);
        if (apkUri == null) {
            Toast.makeText(this, "The downloaded update could not be opened.", Toast.LENGTH_LONG).show();
            return;
        }
        getPreferences(MODE_PRIVATE).edit()
            .remove(PREF_DOWNLOAD_ID)
            .putString(PREF_PENDING_URI, apkUri.toString())
            .apply();
        launchInstaller(apkUri);
    }

    private void launchInstaller(Uri apkUri) {
        if (android.os.Build.VERSION.SDK_INT >= 26 &&
            !getPackageManager().canRequestPackageInstalls()) {
            new AlertDialog.Builder(this)
                .setTitle("Allow Tended updates")
                .setMessage("Android needs permission to install updates downloaded from outside the Play Store. Enable 'Allow from this source' for Tended, then return here.")
                .setPositiveButton("Open settings", (dialog, which) -> {
                    Intent settings = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName())
                    );
                    startActivity(settings);
                })
                .setNegativeButton("Not now", null)
                .show();
            return;
        }

        getPreferences(MODE_PRIVATE).edit().remove(PREF_PENDING_URI).apply();
        Intent install = new Intent(Intent.ACTION_VIEW);
        install.setDataAndType(apkUri, "application/vnd.android.package-archive");
        install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            startActivity(install);
        } catch (Exception error) {
            getPreferences(MODE_PRIVATE).edit().putString(PREF_PENDING_URI, apkUri.toString()).apply();
            Toast.makeText(this, "Android could not open the installer. Please try again.", Toast.LENGTH_LONG).show();
        }
    }
}
