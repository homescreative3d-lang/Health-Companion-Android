package app.tended.care.update;

import android.app.DownloadManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import app.tended.care.AppSettingsActivity;
import app.tended.care.AppVisibility;
import app.tended.care.MainActivity;
import app.tended.care.TendedPrefs;
import app.tended.care.alarms.AlarmScheduler;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.cert.CertificateException;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * In-app updates from the GitHub releases that CI publishes for every change merged to main.
 *
 * The release carries `update.json` ({versionCode, versionName, apkUrl, sha256, notes}).
 *
 * 1. {@link #check} looks for a newer version, every 6 hours and on demand. It never downloads.
 * 2. The person is asked. {@link #start} then hands the download to Android's DownloadManager, which
 *    carries on when Tended is closed and after a lost connection.
 * 3. {@link #downloaded} verifies the file and gives it to Android's PackageInstaller, also with Tended
 *    closed. Android may ask for a confirmation; {@link UpdateStatusReceiver} passes that on.
 *
 * Every step is saved, so a screen opened later shows what is really going on.
 */
public final class UpdateManager {
    public static final long CHECK_INTERVAL_MS = 6L * 60 * 60_000;
    private static final long ASK_AGAIN_MS = 24L * 60 * 60_000;
    /** Installing takes seconds. After this long, something went wrong without Android telling us. */
    private static final long INSTALL_LIMIT_MS = 3L * 60_000;
    private static final String CHANNEL = "tended_updates";
    private static final int NOTIFY_ID = 7_000_100;

    /** Where an update stands. */
    public enum Step { NONE, AVAILABLE, DOWNLOADING, INSTALLING, CONFIRM, FAILED, REINSTALL }

    static final class Info {
        int versionCode;
        String versionName;
        String apkUrl;
        String sha256;
    }

    private UpdateManager() {}

    // ---- State ----

    private static SharedPreferences prefs(Context c) { return TendedPrefs.updates(c); }

    public static Step step(Context c) {
        try {
            return Step.valueOf(prefs(c).getString("step", "NONE"));
        } catch (IllegalArgumentException e) {
            return Step.NONE;
        }
    }

    /** What to tell the person about it. */
    public static String lastStatus(Context c) { return prefs(c).getString("status", ""); }

    /** Name of the newer version, if one was found. */
    public static String newVersion(Context c) { return prefs(c).getString("versionName", ""); }

    public static long lastCheck(Context c) { return prefs(c).getLong("lastCheck", 0); }

    /** Off unless the person turned it on: updates are then downloaded and installed without asking. */
    public static boolean withoutAsking(Context c) { return prefs(c).getBoolean("withoutAsking", false); }

    public static void setWithoutAsking(Context c, boolean on) { prefs(c).edit().putBoolean("withoutAsking", on).apply(); }

    /** Changes made in the app that the server doesn't have yet. */
    public static int waiting(Context c) { return prefs(c).getInt("waiting", 0); }

    public static void setWaiting(Context c, int count) { prefs(c).edit().putInt("waiting", count).apply(); }

    static void set(Context c, Step step, String status) {
        prefs(c).edit().putString("step", step.name()).putString("status", status).putLong("stepAt", System.currentTimeMillis()).commit();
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

    // ---- 1. Check ----

    /** Every 6 hours. Call off the main thread. */
    public static void backgroundCheck(Context c) {
        resume(c);
        if (check(c) != Step.AVAILABLE) return;
        if (withoutAsking(c) && canInstall(c) && waiting(c) == 0) start(c);
        else if (shouldAsk(c)) {
            asked(c);
            notifyUser(c, "Tended " + newVersion(c) + " is available", "Tap to download and install", settingsIntent(c));
        }
    }

    /** Looks for a newer version and says where it stands. Downloads nothing. Call off the main thread. */
    public static synchronized Step check(Context c) {
        Step now = step(c);
        if (now == Step.DOWNLOADING || now == Step.INSTALLING) return now;
        Info info;
        try {
            info = fetchLatest(c);
        } catch (IOException | JSONException e) {
            // Keep an update that was already found.
            if (now == Step.NONE || now == Step.FAILED) set(c, Step.NONE, "Couldn't check for updates. Check your internet connection.");
            return step(c);
        }
        prefs(c).edit()
            .putLong("lastCheck", System.currentTimeMillis())
            .putInt("versionCode", info.versionCode)
            .putString("versionName", info.versionName)
            .putString("apkUrl", info.apkUrl)
            .putString("sha256", info.sha256)
            .commit();
        if (info.versionCode <= installedVersionCode(c)) set(c, Step.NONE, "Tended is up to date.");
        else if (isTestBuild(c)) set(c, Step.REINSTALL, REINSTALL);
        else if (now != Step.CONFIRM) set(c, Step.AVAILABLE, "Version " + info.versionName + " is available.");
        return step(c);
    }

    private static final String REINSTALL = "The Tended on this phone is a test version, which Android can't update. "
        + "Uninstall it once, then install the new one. Updates work by themselves after that.";

    /** Whether to bring an available update up by itself now: once a day at most. */
    public static boolean shouldAsk(Context c) {
        return step(c) == Step.AVAILABLE && System.currentTimeMillis() - prefs(c).getLong("askedAt", 0) > ASK_AGAIN_MS;
    }

    public static void asked(Context c) { prefs(c).edit().putLong("askedAt", System.currentTimeMillis()).commit(); }

    // ---- 2. Download ----

    /** The person agreed: downloads and installs, whether Tended stays open or not. Call off the main thread. */
    public static synchronized void start(Context c) {
        Step now = step(c);
        if (now == Step.DOWNLOADING || now == Step.INSTALLING) return;
        cancelNotice(c);
        File apk = file(c);
        try {
            if (apk == null) throw new IOException("There is no storage space for the update.");
            if (apk.isFile() && prefs(c).getString("sha256", "").equals(sha256(apk))) {
                install(c, apk); // downloaded before, for example when the confirmation was cancelled
                return;
            }
            File[] old = apk.getParentFile().listFiles();
            if (old != null) for (File f : old) //noinspection ResultOfMethodCallIgnored
                f.delete();
            long id = c.getSystemService(DownloadManager.class).enqueue(
                new DownloadManager.Request(Uri.parse(prefs(c).getString("apkUrl", "")))
                    .setTitle("Tended " + newVersion(c))
                    .setDescription("App update")
                    .setMimeType("application/vnd.android.package-archive")
                    .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
                    .setDestinationInExternalFilesDir(c, "updates", apk.getName()));
            prefs(c).edit().putLong("downloadId", id).commit();
            set(c, Step.DOWNLOADING, "Downloading version " + newVersion(c) + ". You can close Tended.");
        } catch (IOException | RuntimeException e) {
            set(c, Step.FAILED, "The download couldn't start. " + (e instanceof IOException ? e.getMessage() : "Check that Android's Downloads app is turned on."));
        }
    }

    public static synchronized void cancel(Context c) {
        if (step(c) != Step.DOWNLOADING) return;
        c.getSystemService(DownloadManager.class).remove(prefs(c).getLong("downloadId", -1));
        set(c, Step.AVAILABLE, "Version " + newVersion(c) + " is available.");
    }

    /** How much is downloaded, from 0 to 100, or -1 when Android doesn't know yet. */
    public static int percent(Context c) {
        try (Cursor q = query(c)) {
            if (q == null || !q.moveToFirst()) return -1;
            long all = q.getLong(q.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
            long done = q.getLong(q.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            return all > 0 ? (int) (done * 100 / all) : -1;
        }
    }

    private static Cursor query(Context c) {
        return c.getSystemService(DownloadManager.class)
            .query(new DownloadManager.Query().setFilterById(prefs(c).getLong("downloadId", -1)));
    }

    private static File file(Context c) {
        File dir = c.getExternalFilesDir("updates");
        return dir == null ? null : new File(dir, "Tended-" + prefs(c).getInt("versionCode", 0) + ".apk");
    }

    // ---- 3. Install ----

    /** Goes on with a download that ended. Call off the main thread. */
    public static synchronized void downloaded(Context c) {
        if (step(c) != Step.DOWNLOADING) return;
        try (Cursor q = query(c)) {
            if (q == null || !q.moveToFirst()) {
                set(c, Step.AVAILABLE, "The download was stopped.");
                return;
            }
            int status = q.getInt(q.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            if (status == DownloadManager.STATUS_FAILED) {
                int reason = q.getInt(q.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                fail(c, reason == DownloadManager.ERROR_INSUFFICIENT_SPACE ? "There isn't enough free space on this phone." : "The download didn't finish. Check your internet connection.");
                return;
            }
            if (status != DownloadManager.STATUS_SUCCESSFUL) return; // still going, or waiting for a connection
        }
        File apk = file(c);
        try {
            if (apk == null || !apk.isFile() || !prefs(c).getString("sha256", "").equals(sha256(apk))) {
                if (apk != null) //noinspection ResultOfMethodCallIgnored
                    apk.delete();
                throw new IOException("The download was damaged. Please try again.");
            }
            install(c, apk);
        } catch (IOException | RuntimeException e) {
            fail(c, e.getMessage() == null ? "The update couldn't be installed." : e.getMessage());
        }
    }

    /**
     * Catches up with what happened while nobody was looking: a finished download, an update that is
     * already installed, or an installation Android never reported on. Call off the main thread.
     */
    public static synchronized void resume(Context c) {
        Step now = step(c);
        if (now != Step.NONE && prefs(c).getInt("versionCode", 0) <= installedVersionCode(c)) set(c, Step.NONE, "Tended is up to date.");
        else if (now == Step.DOWNLOADING) downloaded(c);
        else if (now == Step.INSTALLING && System.currentTimeMillis() - prefs(c).getLong("stepAt", 0) > INSTALL_LIMIT_MS)
            set(c, Step.FAILED, "Android didn't finish installing the update. Please try again.");
    }

    /** After Android replaced the app. Tells the person when they had started an update. */
    public static synchronized void replaced(Context c) {
        Step before = step(c);
        set(c, Step.NONE, "Tended is up to date.");
        File apk = file(c);
        if (apk != null) //noinspection ResultOfMethodCallIgnored
            apk.delete();
        if (before == Step.INSTALLING || before == Step.CONFIRM)
            notifyUser(c, "Tended was updated", "Version " + installedVersionName(c) + " is ready. Tap to open.",
                PendingIntent.getActivity(c, 4, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
    }

    /** Saves the problem, and says so if Tended isn't on the screen. */
    static void fail(Context c, String why) {
        set(c, Step.FAILED, why);
        if (!AppVisibility.isForeground()) notifyUser(c, "Tended wasn't updated", why, settingsIntent(c));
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
            return i;
        } finally {
            conn.disconnect();
        }
    }

    private static void install(Context c, File apk) throws IOException {
        if (!sameKey(c, apk)) {
            set(c, Step.REINSTALL, REINSTALL);
            if (!AppVisibility.isForeground()) notifyUser(c, "Tended wasn't updated", REINSTALL, settingsIntent(c));
            return;
        }
        set(c, Step.INSTALLING, "Installing version " + newVersion(c) + ". Tended closes for a moment.");
        PackageInstaller installer = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(c.getPackageName());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) params.setInstallReason(PackageManager.INSTALL_REASON_USER);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        // One that was never confirmed would only take up space.
        for (PackageInstaller.SessionInfo old : installer.getMySessions()) installer.abandonSession(old.getSessionId());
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

    /** Built without the release key, so a release can't replace it. */
    @SuppressWarnings("deprecation")
    static boolean isTestBuild(Context c) {
        try {
            Signature[] mine = c.getPackageManager().getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES).signatures;
            if (mine == null || mine.length == 0) return false;
            X509Certificate cert = (X509Certificate) CertificateFactory.getInstance("X.509")
                .generateCertificate(new ByteArrayInputStream(mine[0].toByteArray()));
            return cert.getSubjectX500Principal().getName().contains("Android Debug");
        } catch (PackageManager.NameNotFoundException | CertificateException e) {
            return false;
        }
    }

    /** Android only replaces an app with one signed by the same key. */
    @SuppressWarnings("deprecation")
    private static boolean sameKey(Context c, File apk) throws IOException {
        PackageInfo next = c.getPackageManager().getPackageArchiveInfo(apk.getPath(), PackageManager.GET_SIGNATURES);
        if (next == null || !c.getPackageName().equals(next.packageName)) throw new IOException("The download is not a Tended update.");
        try {
            Signature[] mine = c.getPackageManager().getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES).signatures;
            // Some phones don't read the key from a file. Android checks it again when installing.
            return next.signatures == null || next.signatures.length == 0 || mine == null || Arrays.equals(next.signatures, mine);
        } catch (PackageManager.NameNotFoundException e) {
            return true;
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
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(tap)
            .setAutoCancel(true)
            .build();
        try {
            NotificationManagerCompat.from(c).notify(NOTIFY_ID, n);
        } catch (SecurityException ignored) {
            // no notification permission
        }
    }

    static void cancelNotice(Context c) { NotificationManagerCompat.from(c).cancel(NOTIFY_ID); }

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
