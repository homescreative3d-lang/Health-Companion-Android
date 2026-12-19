package app.tended.care.update;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import app.tended.care.AppSettingsActivity;
import app.tended.care.TendedPrefs;
import app.tended.care.alarms.AlarmScheduler;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * In-app updates from the GitHub releases that CI publishes for every change merged to main.
 *
 * The release carries `update.json` ({versionCode, versionName, apkUrl, sha256, notes}). Updates
 * are checked every 6 hours in the background (and on demand from the "App updates & alarms"
 * screen), downloaded, verified against the SHA-256 in the manifest and installed with
 * Android's PackageInstaller. Android asks the user to confirm the first update; from then on
 * (Android 12+) updates install without a prompt.
 */
public final class UpdateManager {
    public static final long CHECK_INTERVAL_MS = 6L * 60 * 60_000;
    static final String CHANNEL = "tended_updates";
    static final int NOTIFY_ID = 7_000_100;

    public interface Listener {
        /** Progress or result text, called on a background thread. */
        void onStatus(String message);
    }

    /** Outcome of a check. */
    public enum Result { UP_TO_DATE, AVAILABLE, NEEDS_INSTALL_PERMISSION, INSTALLING, FAILED }

    static final class Info {
        int versionCode;
        String versionName;
        String apkUrl;
        String sha256;
        String notes;
    }

    private UpdateManager() {}

    // ---- Preferences ----

    public static boolean autoUpdate(Context c) {
        return TendedPrefs.updates(c).getBoolean("auto", true);
    }

    public static void setAutoUpdate(Context c, boolean on) {
        TendedPrefs.updates(c).edit().putBoolean("auto", on).apply();
    }

    public static long lastCheck(Context c) {
        return TendedPrefs.updates(c).getLong("lastCheck", 0);
    }

    public static String lastStatus(Context c) {
        return TendedPrefs.updates(c).getString("status", "");
    }

    static void setStatus(Context c, String s, Listener l) {
        TendedPrefs.updates(c).edit().putString("status", s).apply();
        if (l != null) l.onStatus(s);
    }

    public static long installedVersionCode(Context c) {
        try {
            PackageInfo p = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? p.getLongVersionCode() : p.versionCode;
        } catch (PackageManager.NameNotFoundException e) {
            return 0;
        }
    }

    public static String installedVersionName(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "?";
        }
    }

    /** True when Android lets Tended install its own updates ("Install unknown apps"). */
    public static boolean canInstall(Context c) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || c.getPackageManager().canRequestPackageInstalls();
    }

    // ---- Check / download / install ----

    /** Periodic background check. Call off the main thread. */
    public static void backgroundCheck(Context c) {
        checkAndInstall(c, false, null);
    }

    /**
     * Checks for a newer release and, when {@code manual} or auto-update is on, downloads and
     * installs it. Call off the main thread.
     */
    public static synchronized Result checkAndInstall(Context c, boolean manual, Listener l) {
        Info info;
        try {
            setStatus(c, "Checking for updates…", l);
            info = fetchLatest(c);
            TendedPrefs.updates(c).edit().putLong("lastCheck", System.currentTimeMillis()).apply();
        } catch (IOException | JSONException e) {
            setStatus(c, "Couldn't check for updates. Check your internet connection.", l);
            return Result.FAILED;
        }
        if (info.versionCode <= installedVersionCode(c)) {
            setStatus(c, "Tended is up to date (version " + installedVersionName(c) + ").", l);
            return Result.UP_TO_DATE;
        }
        if (!manual && !autoUpdate(c)) {
            setStatus(c, "Version " + info.versionName + " is available.", l);
            notifyUser(c, "Tended " + info.versionName + " is available", "Tap to update", settingsIntent(c));
            return Result.AVAILABLE;
        }
        if (!canInstall(c)) {
            setStatus(c, "Version " + info.versionName + " is ready. Allow Tended to install updates to continue.", l);
            if (!manual) notifyUser(c, "Tended " + info.versionName + " is ready", "Allow updates to install it", settingsIntent(c));
            return Result.NEEDS_INSTALL_PERMISSION;
        }
        try {
            File apk = download(c, info, l);
            setStatus(c, "Installing version " + info.versionName + "…", l);
            install(c, apk);
            return Result.INSTALLING;
        } catch (IOException e) {
            setStatus(c, "Update failed: " + e.getMessage(), l);
            return Result.FAILED;
        }
    }

    static Info fetchLatest(Context c) throws IOException, JSONException {
        int res = c.getResources().getIdentifier("tended_update_manifest_url", "string", c.getPackageName());
        if (res == 0) throw new IOException("No update source configured");
        HttpURLConnection conn = open(c.getString(res));
        try {
            if (conn.getResponseCode() != 200) throw new IOException("HTTP " + conn.getResponseCode());
            JSONObject o = new JSONObject(readAll(conn.getInputStream()));
            Info i = new Info();
            i.versionCode = o.getInt("versionCode");
            i.versionName = o.optString("versionName", String.valueOf(i.versionCode));
            i.apkUrl = o.getString("apkUrl");
            i.sha256 = o.getString("sha256").toLowerCase();
            i.notes = o.optString("notes", "");
            return i;
        } finally {
            conn.disconnect();
        }
    }

    private static File download(Context c, Info info, Listener l) throws IOException {
        File dir = new File(c.getCacheDir(), "updates");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("No storage space");
        File apk = new File(dir, "Tended-" + info.versionCode + ".apk");
        if (apk.isFile() && info.sha256.equals(sha256(apk))) return apk;
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) //noinspection ResultOfMethodCallIgnored
            f.delete();

        HttpURLConnection conn = open(info.apkUrl);
        try {
            if (conn.getResponseCode() != 200) throw new IOException("download HTTP " + conn.getResponseCode());
            long total = conn.getContentLength();
            try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(apk)) {
                byte[] buf = new byte[64 * 1024];
                long done = 0;
                int lastPct = -1;
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    done += n;
                    int pct = total > 0 ? (int) (done * 100 / total) : -1;
                    if (pct != lastPct && pct % 10 == 0) {
                        lastPct = pct;
                        setStatus(c, "Downloading version " + info.versionName + "… " + pct + "%", l);
                    }
                }
            }
        } finally {
            conn.disconnect();
        }
        if (!info.sha256.equals(sha256(apk))) {
            //noinspection ResultOfMethodCallIgnored
            apk.delete();
            throw new IOException("the download was corrupted. Please try again.");
        }
        PackageInfo archive = c.getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
        if (archive == null || !c.getPackageName().equals(archive.packageName)) {
            //noinspection ResultOfMethodCallIgnored
            apk.delete();
            throw new IOException("the download is not a Tended update.");
        }
        return apk;
    }

    private static void install(Context c, File apk) throws IOException {
        PackageInstaller installer = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(c.getPackageName());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) params.setInstallReason(PackageManager.INSTALL_REASON_USER);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int sessionId = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(sessionId)) {
            try (InputStream in = new FileInputStream(apk); OutputStream out = session.openWrite("tended.apk", 0, apk.length())) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                session.fsync(out);
            }
            Intent status = new Intent(c, UpdateStatusReceiver.class).setAction(UpdateStatusReceiver.ACTION);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
            session.commit(PendingIntent.getBroadcast(c, sessionId, status, flags).getIntentSender());
        }
    }

    // ---- Helpers ----

    static PendingIntent settingsIntent(Context c) {
        return PendingIntent.getActivity(c, 2, new Intent(c, AppSettingsActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static void notifyUser(Context c, String title, String text, PendingIntent tap) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm.getNotificationChannel(CHANNEL) == null)
                nm.createNotificationChannel(new NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT));
        }
        Notification n = new NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(AlarmScheduler.smallIcon(c))
            .setColor(0xFF0B7A6E)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .build();
        try {
            NotificationManagerCompat.from(c).notify(NOTIFY_ID, n);
        } catch (SecurityException ignored) {
            // no notification permission
        }
    }

    private static HttpURLConnection open(String url) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setInstanceFollowRedirects(true);
        conn.setConnectTimeout(20_000);
        conn.setReadTimeout(60_000);
        conn.setRequestProperty("Accept", "application/octet-stream, application/json");
        conn.setRequestProperty("Cache-Control", "no-cache");
        return conn;
    }

    private static String readAll(InputStream in) throws IOException {
        try (InputStream s = in) {
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = s.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        }
    }

    static String sha256(File f) throws IOException {
        try (InputStream in = new FileInputStream(f)) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
            StringBuilder sb = new StringBuilder();
            for (byte b : md.digest()) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
    }
}
