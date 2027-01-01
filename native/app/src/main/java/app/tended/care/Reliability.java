package app.tended.care;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import app.tended.care.alarms.AlarmScheduler;
import app.tended.care.alarms.AlarmStore;
import java.util.ArrayList;
import java.util.List;

/** Phone settings that can stop medicine alarms from ringing, and how to fix each one. */
public final class Reliability {
    public static final class Check {
        public final String key;
        public final String title;
        public final String detail;
        public final boolean ok;
        public final Intent fix;

        Check(String key, String title, String detail, boolean ok, Intent fix) {
            this.key = key;
            this.title = title;
            this.detail = detail;
            this.ok = ok;
            this.fix = fix;
        }
    }

    static final String OVER_APPS = "overApps";

    private Reliability() {}

    public static List<Check> checks(Context c) {
        String pkg = c.getPackageName();
        Uri pkgUri = Uri.parse("package:" + pkg);
        List<Check> out = new ArrayList<>();
        boolean quiet = "notification".equals(AlarmStore.alertMode(c));

        Intent notif = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg)
            : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkgUri);
        out.add(new Check("notifications", "Notifications allowed",
            "Alarms are shown as notifications.", NotificationManagerCompat.from(c).areNotificationsEnabled(), notif));

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            NotificationChannel ch = nm.getNotificationChannel(quiet ? AlarmScheduler.reminderChannel(c) : AlarmScheduler.alarmChannel(c));
            boolean on = ch == null || ch.getImportance() >= NotificationManager.IMPORTANCE_HIGH;
            out.add(new Check("channel", "Reminder sound on",
                "Medicine reminders must be set to make sound and pop on screen.", on,
                new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, pkg)
                    .putExtra(Settings.EXTRA_CHANNEL_ID, ch == null ? "" : ch.getId())));
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            out.add(new Check("exact", "Alarms & reminders allowed",
                "Lets alarms ring at the exact minute.", AlarmScheduler.canScheduleExact(c),
                new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkgUri)));
        }

        if (Build.VERSION.SDK_INT >= 34) {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            out.add(new Check("fullscreen", "Full-screen alarms allowed",
                "Shows the alarm over the lock screen.", nm.canUseFullScreenIntent(),
                new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, pkgUri)));
        }

        if (!quiet && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            out.add(new Check(OVER_APPS, "Alarm opens over other apps",
                "Shows the alarm while you use another app. Choose Tended in the list, then turn it on.",
                AlarmScheduler.canOpenOverApps(c), new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, pkgUri)));
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
            @SuppressWarnings("BatteryLife")
            Intent battery = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, pkgUri);
            out.add(new Check("battery", "Battery saver won't stop alarms",
                "Keeps alarms and background updates running.", pm.isIgnoringBatteryOptimizations(pkg), battery));
        }
        return out;
    }

    public static int problems(Context c) {
        int n = 0;
        for (Check ch : checks(c)) if (!ch.ok) n++;
        return n;
    }
}
