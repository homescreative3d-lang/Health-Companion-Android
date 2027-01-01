package app.tended.care.alarms;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import app.tended.care.AppVisibility;
import app.tended.care.MainActivity;
import app.tended.care.TendedPrefs;
import java.text.DateFormat;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Date;
import java.util.LinkedHashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Turns the stored schedule into OS alarms and rings them.
 *
 * Alarms use {@link AlarmManager#setAlarmClock}, the most reliable Android alarm type: it fires
 * on time in Doze, survives the app being swiped away, and shows the next alarm on the lock
 * screen. A ringing alarm is a high-priority, insistent notification on the alarm audio stream
 * with a full-screen screen over the lock screen.
 */
public final class AlarmScheduler {
    public static final String ACTION_FIRE = "app.tended.care.action.ALARM_FIRE";
    public static final String EXTRA_ID = "alarmId";
    /** At most this many OS alarms at once (Android allows ~500 per app). */
    private static final int MAX_SCHEDULED = 400;
    /** Gentle reminders, for people who chose notifications instead of a ringing alarm. */
    private static final String CH_REMINDER = "tended_reminder";
    private static final int NOTE_OPEN_APP = 7_000_002;
    /** One notification for everything that rings, so one tap answers it. */
    private static final int NOTE_RINGING = 7_000_003;
    private static final long DAY = 24L * 60 * 60_000;
    private static final String CH_MISSED = "tended_missed";
    private static final String KEY_SCHEDULED = "scheduledIds";
    static final long RING_TIMEOUT_MS = 10 * 60_000;

    private AlarmScheduler() {}

    /** Re-registers every future, unhandled alarm with the OS; cancels the rest. Safe to call often. */
    public static synchronized int rescheduleAll(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        SharedPreferences p = TendedPrefs.alarms(c);
        Set<Integer> previous = parseIds(p.getString(KEY_SCHEDULED, ""));
        long t = System.currentTimeMillis();
        // Nearest first. Later ones follow each time an alarm fires, every hour and after a restart.
        Map<Integer, Long> next = new LinkedHashMap<>();
        for (JSONObject a : AlarmStore.all(c)) {
            if (next.size() >= MAX_SCHEDULED) break;
            int id = a.optInt("id");
            long at = a.optLong("at");
            // One that is only just due stays registered until it has rung.
            if (at <= t - AlarmStore.LATE_MS || AlarmStore.isFired(c, id) || AlarmStore.isHandled(c, a.optString("doseId"))) continue;
            next.put(id, at);
        }
        // Old ones go first: Android throws if an app ever holds more than 500 at once.
        for (int id : previous) if (!next.containsKey(id)) cancel(c, am, id);
        for (Map.Entry<Integer, Long> e : next.entrySet()) schedule(c, am, e.getKey(), e.getValue());
        Set<Integer> now = next.keySet();
        StringBuilder sb = new StringBuilder();
        for (int id : now) sb.append(id).append(',');
        p.edit().putString(KEY_SCHEDULED, sb.toString()).apply();
        return now.size();
    }

    /** Number of alarms currently registered with the OS. */
    public static int scheduledCount(Context c) {
        return parseIds(TendedPrefs.alarms(c).getString(KEY_SCHEDULED, "")).size();
    }

    /** True when alarms can fire at the exact minute (Android 12+ may require user consent). */
    public static boolean canScheduleExact(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        return am != null && am.canScheduleExactAlarms();
    }

    private static void schedule(Context c, AlarmManager am, int id, long at) {
        PendingIntent fire = firePendingIntent(c, id, PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            if (canScheduleExact(c)) {
                PendingIntent show = PendingIntent.getActivity(
                    c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), fire);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, at, fire);
            }
        } catch (SecurityException e) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire);
        }
    }

    private static void cancel(Context c, AlarmManager am, int id) {
        PendingIntent pi = firePendingIntent(c, id, PendingIntent.FLAG_NO_CREATE);
        if (pi != null) {
            am.cancel(pi);
            pi.cancel();
        }
    }

    private static PendingIntent firePendingIntent(Context c, int id, int flags) {
        Intent i = new Intent(c, AlarmReceiver.class)
            .setAction(ACTION_FIRE)
            .setData(Uri.parse("tended://alarm/" + id))
            .putExtra(EXTRA_ID, id);
        return PendingIntent.getBroadcast(c, id, i, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Earliest scheduled alarm, or null. */
    public static JSONObject next(Context c) {
        long t = System.currentTimeMillis();
        for (JSONObject a : AlarmStore.all(c))
            if (a.optLong("at") > t && !AlarmStore.isFired(c, a.optInt("id")) && !AlarmStore.isHandled(c, a.optString("doseId")))
                return a;
        return null;
    }

    // ---- Ringing ----

    /** Notification channel for the chosen tone/vibration (channels are immutable once created). */
    public static String alarmChannel(Context c) {
        String tone = AlarmStore.tone(c);
        int raw = c.getResources().getIdentifier("tended_" + tone, "raw", c.getPackageName());
        if (raw == 0) {
            tone = "chime";
            raw = c.getResources().getIdentifier("tended_chime", "raw", c.getPackageName());
        }
        boolean vibrate = AlarmStore.vibrate(c);
        String id = "tended_alarm_" + tone + (vibrate ? "_vibrate" : "_silent");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm.getNotificationChannel(id) == null) {
                NotificationChannel ch = new NotificationChannel(id, "Medicine alarms", NotificationManager.IMPORTANCE_HIGH);
                ch.setDescription("Rings for medicine doses, even when the phone is locked");
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                if (raw != 0) ch.setSound(Uri.parse("android.resource://" + c.getPackageName() + "/" + raw), attrs);
                ch.enableVibration(vibrate);
                if (vibrate) ch.setVibrationPattern(new long[] {0, 600, 400, 600, 400, 600});
                ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                ch.setBypassDnd(true);
                ch.enableLights(true);
                ch.setLightColor(0xFF0B7A6E);
                nm.createNotificationChannel(ch);
            }
            // Remove channels of tones no longer selected so the settings list stays tidy.
            for (NotificationChannel old : nm.getNotificationChannels())
                if ((old.getId().startsWith("tended_alarm_") && !old.getId().equals(id)) || old.getId().startsWith("tended-alarm-")) nm.deleteNotificationChannel(old.getId());
        }
        return id;
    }

    /** Reminds about these slots: one ringing alarm, or notifications for people who chose that. */
    static void remind(Context c, List<JSONObject> due) {
        boolean anyLoud = false;
        for (JSONObject a : due) {
            boolean loud = !"notification".equals(AlarmStore.alertMode(c)) || "test".equals(a.optString("kind"));
            Ringing.add(c, a, loud);
            if (!loud) notifyOnce(c, a);
            anyLoud |= loud;
        }
        if (anyLoud) ring(c, true);
    }

    public static String reminderChannel(Context c) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm.getNotificationChannel(CH_REMINDER) == null) {
                NotificationChannel ch = new NotificationChannel(CH_REMINDER, "Medicine reminders", NotificationManager.IMPORTANCE_HIGH);
                ch.setDescription("One sound when a dose is due");
                ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                nm.createNotificationChannel(ch);
            }
        }
        return CH_REMINDER;
    }

    /** One notification for each dose: a later reminder replaces the earlier one and sounds again. */
    private static void notifyOnce(Context c, JSONObject a) {
        String doseId = a.optString("doseId");
        int shown = AlarmStore.slotId(doseId, 0);
        PendingIntent open = PendingIntent.getActivity(
            c, shown, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, reminderChannel(c))
            .setSmallIcon(smallIcon(c))
            .setColor(0xFF0B7A6E)
            .setContentTitle(a.optString("title", "Medicine reminder"))
            .setContentText(a.optString("body", ""))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(open)
            .setAutoCancel(true);
        if ("due".equals(a.optString("kind", "due"))) b.addAction(0, "Taken", action(c, AlarmActionReceiver.ACTION_TAKEN, shown, doseId));
        b.addAction(0, "Snooze 5 min", action(c, AlarmActionReceiver.ACTION_SNOOZE, shown, doseId));
        b.addAction(0, "Dismiss", action(c, AlarmActionReceiver.ACTION_DISMISS, shown, doseId));
        try {
            NotificationManagerCompat.from(c).notify(shown, b.build());
        } catch (SecurityException ignored) {
            // notification permission revoked; the app shows a warning on Today
        }
    }

    /**
     * The phone holds a month of alarms. If nobody opens the app and it can't reach the server either,
     * they would run out without a sound, so it asks to be opened a few days before.
     */
    public static void warnIfRunningOut(Context c) {
        long until = AlarmStore.plannedUntil(c);
        long now = System.currentTimeMillis();
        if (until == 0 || until - now > 4 * DAY || AlarmStore.all(c).isEmpty()) return;
        if (now - AlarmStore.lastWarned(c) < DAY) return;
        AlarmStore.setLastWarned(c, now);
        PendingIntent open = PendingIntent.getActivity(
            c, 2, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            NotificationManagerCompat.from(c).notify(NOTE_OPEN_APP, new NotificationCompat.Builder(c, reminderChannel(c))
                .setSmallIcon(smallIcon(c))
                .setColor(0xFF0B7A6E)
                .setContentTitle("Open Tended to keep your reminders")
                .setContentText("This phone has reminders for only a few more days.")
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setContentIntent(open)
                .setAutoCancel(true)
                .build());
        } catch (SecurityException ignored) {
            // no notification permission
        }
    }

    /** True when the alarm screen may open while another app is in use (Android 10+ asks the user). */
    public static boolean canOpenOverApps(Context c) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || Settings.canDrawOverlays(c);
    }

    /** Rings for everything that is due or coming up now, as one alarm. {@code fresh}: something new is due. */
    private static void ring(Context c, boolean fresh) {
        List<JSONObject> now = Ringing.loud(c);
        if (now.isEmpty()) return;
        StringBuilder doses = new StringBuilder();
        boolean due = false;
        for (JSONObject a : now) {
            doses.append(doses.length() == 0 ? "" : ",").append(a.optString("doseId"));
            due |= "due".equals(a.optString("kind", "due"));
        }

        Intent screen = new Intent(c, AlarmActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION);
        PendingIntent full = PendingIntent.getActivity(c, NOTE_RINGING, screen, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        NotificationCompat.Builder b = new NotificationCompat.Builder(c, alarmChannel(c))
            .setSmallIcon(smallIcon(c))
            .setColor(0xFF0B7A6E)
            .setContentTitle(title(now))
            .setContentText(body(now))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(full)
            .setFullScreenIntent(full, true)
            .setTimeoutAfter(RING_TIMEOUT_MS);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            int raw = c.getResources().getIdentifier("tended_" + AlarmStore.tone(c), "raw", c.getPackageName());
            if (raw != 0) b.setSound(Uri.parse("android.resource://" + c.getPackageName() + "/" + raw), android.media.AudioManager.STREAM_ALARM);
            if (AlarmStore.vibrate(c)) b.setVibrate(new long[] {0, 600, 400, 600});
        }
        if (due) b.addAction(0, "Taken", action(c, AlarmActionReceiver.ACTION_TAKEN, NOTE_RINGING, doses.toString()));
        b.addAction(0, "Snooze 5 min", action(c, AlarmActionReceiver.ACTION_SNOOZE, NOTE_RINGING, doses.toString()));
        b.addAction(0, "Dismiss", action(c, AlarmActionReceiver.ACTION_DISMISS, NOTE_RINGING, doses.toString()));

        Notification n = b.build();
        n.flags |= Notification.FLAG_INSISTENT; // keep ringing until the user responds (or timeout)
        try {
            NotificationManagerCompat.from(c).notify(NOTE_RINGING, n);
        } catch (SecurityException ignored) {
            // notification permission revoked; Reliability screen tells the user
        }
        // Android opens the screen by itself only when the phone is locked or its screen is off. While the
        // phone is in use, in Tended or in another app, it shows a small banner, so open the alarm itself.
        if (AppVisibility.isForeground() || (fresh && canOpenOverApps(c))) {
            try {
                c.startActivity(screen);
            } catch (RuntimeException ignored) {
                // refused by this phone: the banner still rings, and the next alarms must be set
            }
        }
    }

    /** "Metformin: take 1 tablet", or "3 medicines" when several ring together. */
    static String title(List<JSONObject> now) {
        return now.size() == 1 ? now.get(0).optString("title", "Medicine reminder") : "⏰ " + now.size() + " medicines";
    }

    static String body(List<JSONObject> now) {
        if (now.size() == 1) return now.get(0).optString("body", "");
        StringBuilder sb = new StringBuilder();
        for (JSONObject a : now) sb.append(sb.length() == 0 ? "" : ", ").append(a.optString("title").replace("⏰ ", "").replaceAll(": take .*", ""));
        return sb.toString();
    }

    /** Takes these doses off the screen: they were answered here, in the app or on another phone. */
    public static void stop(Context c, Collection<String> doses) {
        if (Ringing.of(c, doses).isEmpty()) return;
        boolean wasLoud = !Ringing.loud(c).isEmpty();
        Ringing.remove(c, doses);
        for (String d : doses) NotificationManagerCompat.from(c).cancel(AlarmStore.slotId(d, 0));
        if (wasLoud) {
            NotificationManagerCompat.from(c).cancel(NOTE_RINGING);
            ring(c, false); // anything left
        }
        AlarmActivity.refresh();
    }

    /** These doses were taken or skipped in the app or on another phone. True if something was left to ring. */
    public static boolean recorded(Context c, Collection<String> doses) {
        stop(c, doses);
        boolean removed = false;
        for (String d : doses) removed |= !AlarmStore.removeDose(c, d).isEmpty(); // a snoozed one, too
        return removed;
    }

    /** Silences everything, for example after signing out. */
    public static void stopAll(Context c) {
        Ringing.clear(c);
        NotificationManagerCompat.from(c).cancel(NOTE_RINGING);
        AlarmActivity.refresh();
    }

    static PendingIntent action(Context c, String action, int note, String doses) {
        Intent i = new Intent(c, AlarmActionReceiver.class)
            .setAction(action)
            .setData(Uri.parse("tended://alarm/" + note + "/" + action))
            .putExtra(AlarmActionReceiver.EXTRA_DOSES, doses);
        return PendingIntent.getBroadcast(c, note, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    public static int smallIcon(Context c) {
        int icon = c.getResources().getIdentifier("ic_stat_tended", "drawable", c.getPackageName());
        return icon != 0 ? icon : c.getApplicationInfo().icon;
    }

    /** Schedules a sample alarm in a few seconds so the user can hear and see how reminders ring. */
    public static void scheduleTest(Context c) {
        long at = System.currentTimeMillis() + 5_000;
        try {
            JSONObject a = new JSONObject()
                .put("id", AlarmStore.slotId("test", at))
                .put("at", at)
                .put("due", at)
                .put("doseId", "test-" + at)
                .put("date", "")
                .put("kind", "test")
                .put("source", "snooze")
                .put("title", "⏰ Test alarm")
                .put("body", "This is how Tended medicine reminders ring");
            AlarmStore.add(c, a);
            rescheduleAll(c);
        } catch (JSONException ignored) {
            // unreachable
        }
    }

    // ---- Missed alarms (phone was off or the alarm could not fire) ----

    /** After a reboot or update, tells the user about reminder slots that passed without ringing. */
    public static void reportMissed(Context c) {
        long t = System.currentTimeMillis();
        List<String> lines = new ArrayList<>();
        Set<String> doses = new LinkedHashSet<>();
        for (JSONObject a : AlarmStore.all(c)) {
            long at = a.optLong("at");
            int id = a.optInt("id");
            String dose = a.optString("doseId");
            if (at > t - 60_000 || at < t - DAY) continue;
            if (AlarmStore.isFired(c, id) || AlarmStore.isHandled(c, dose) || "test".equals(a.optString("kind"))) continue;
            AlarmStore.markFired(c, id);
            if (doses.add(dose)) {
                String when = DateFormat.getTimeInstance(DateFormat.SHORT).format(new Date(a.optLong("due", at)));
                lines.add(a.optString("title").replace("⏰ ", "") + " · " + when);
            }
        }
        if (lines.isEmpty()) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm.getNotificationChannel(CH_MISSED) == null)
                nm.createNotificationChannel(new NotificationChannel(CH_MISSED, "Missed reminders", NotificationManager.IMPORTANCE_HIGH));
        }
        NotificationCompat.InboxStyle style = new NotificationCompat.InboxStyle();
        for (String l : lines) style.addLine(l);
        PendingIntent open = PendingIntent.getActivity(
            c, 1, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new NotificationCompat.Builder(c, CH_MISSED)
            .setSmallIcon(smallIcon(c))
            .setColor(0xFF0B7A6E)
            .setContentTitle(lines.size() == 1 ? "Missed medicine reminder" : lines.size() + " missed medicine reminders")
            .setContentText(lines.get(0))
            .setStyle(style)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(open)
            .setAutoCancel(true)
            .build();
        try {
            NotificationManagerCompat.from(c).notify(7_000_001, n);
        } catch (SecurityException ignored) {
            // no notification permission
        }
    }

    private static Set<Integer> parseIds(String s) {
        Set<Integer> out = new LinkedHashSet<>();
        for (String part : s.split(",")) {
            try {
                if (!part.isEmpty()) out.add(Integer.parseInt(part));
            } catch (NumberFormatException ignored) {
                // skip
            }
        }
        return out;
    }

    static JSONArray toArray(List<JSONObject> list) {
        JSONArray arr = new JSONArray();
        for (JSONObject o : list) arr.put(o);
        return arr;
    }
}
