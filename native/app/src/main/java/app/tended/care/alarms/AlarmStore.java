package app.tended.care.alarms;

import android.content.Context;
import android.content.SharedPreferences;
import app.tended.care.TendedPrefs;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The alarm schedule, persisted on the device so alarms survive the app being closed, killed,
 * updated or the phone rebooting.
 *
 * Each alarm: {id, at, due, doseId, date, kind ("before" | "due" | "test"), title, body}.
 */
public final class AlarmStore {
    private static final String KEY_ALARMS = "alarms";
    private static final String KEY_FIRED = "fired";
    private static final String KEY_HANDLED = "handled";
    private static final String KEY_OFFLINE = "recordedOffline";
    /** Alarms older than this are dropped from storage. */
    private static final long KEEP_PAST_MS = 26L * 60 * 60_000;
    /** A reminder this late still rings. Later than that it is reported as missed. */
    static final long LATE_MS = 10 * 60_000;

    private AlarmStore() {}

    /** Stable numeric id for one alarm slot; matches the id the web app computes. */
    public static int slotId(String doseId, long at) {
        int h = 0;
        String s = doseId + "|" + at;
        for (int i = 0; i < s.length(); i++) h = 31 * h + s.charAt(i);
        return (int) (Math.abs((long) h) % 2_000_000_000L);
    }

    public static synchronized List<JSONObject> all(Context c) {
        List<JSONObject> out = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(prefs(c).getString(KEY_ALARMS, "[]"));
            for (int i = 0; i < arr.length(); i++) out.add(arr.getJSONObject(i));
        } catch (JSONException ignored) {
            // corrupt storage: start fresh
        }
        return out;
    }

    /**
     * Replaces every stored alarm for the given dates with {@code items}; alarms for other dates
     * are kept. Returns true if the stored schedule changed.
     */
    public static synchronized boolean replaceForDates(Context c, Collection<String> dates, List<JSONObject> items) {
        Map<Integer, JSONObject> merged = new LinkedHashMap<>();
        long cutoff = System.currentTimeMillis() - KEEP_PAST_MS;
        for (JSONObject a : all(c)) {
            boolean snooze = "snooze".equals(a.optString("source"));
            if (a.optLong("at") < cutoff) continue;
            // The new plan only has what is still to come. One that is due this moment must not get lost.
            if (!snooze && !isWaiting(c, a) && dates.contains(a.optString("date"))) continue;
            merged.put(a.optInt("id"), a);
        }
        for (JSONObject a : items) merged.put(a.optInt("id"), a);
        return save(c, new ArrayList<>(merged.values()));
    }

    /** Due, and not rung or recorded yet. */
    private static boolean isWaiting(Context c, JSONObject a) {
        long late = System.currentTimeMillis() - a.optLong("at");
        return late >= 0 && late < LATE_MS && !isFired(c, a.optInt("id")) && !isHandled(c, a.optString("doseId"));
    }

    /** Everything that should ring now, each handed out once. */
    static synchronized List<JSONObject> takeDue(Context c) {
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject a : all(c)) {
            if (!isWaiting(c, a)) continue;
            markFired(c, a.optInt("id"));
            out.add(a);
        }
        return out;
    }

    public static synchronized void add(Context c, JSONObject item) {
        List<JSONObject> list = all(c);
        for (Iterator<JSONObject> it = list.iterator(); it.hasNext(); )
            if (it.next().optInt("id") == item.optInt("id")) it.remove();
        list.add(item);
        save(c, list);
    }

    /** Removes all alarms of one dose (after it was recorded). */
    public static synchronized List<Integer> removeDose(Context c, String doseId) {
        List<Integer> removed = new ArrayList<>();
        List<JSONObject> keep = new ArrayList<>();
        for (JSONObject a : all(c)) {
            if (doseId.equals(a.optString("doseId"))) removed.add(a.optInt("id"));
            else keep.add(a);
        }
        save(c, keep);
        return removed;
    }

    public static synchronized void clear(Context c) {
        prefs(c).edit().remove(KEY_ALARMS).remove(KEY_OFFLINE).remove("plannedUntil").remove("ownPlan").apply();
    }

    // ---- Fired / handled bookkeeping (prevents double rings and missed-alarm false positives) ----

    public static synchronized boolean isFired(Context c, int id) {
        return prefs(c).getString(KEY_FIRED, "").contains("," + id + ",");
    }

    public static synchronized void markFired(Context c, int id) {
        String s = prefs(c).getString(KEY_FIRED, ",");
        if (s.contains("," + id + ",")) return;
        s = s + id + ",";
        // keep roughly the last 400 ids
        if (s.length() > 5000) s = "," + s.substring(s.indexOf(',', s.length() - 4400) + 1);
        prefs(c).edit().putString(KEY_FIRED, s).commit();
    }

    public static synchronized boolean isHandled(Context c, String doseId) {
        try {
            return new JSONObject(prefs(c).getString(KEY_HANDLED, "{}")).has(doseId);
        } catch (JSONException e) {
            return false;
        }
    }

    /** Remembers that the user recorded this dose from the alarm, so its other slots stay quiet. */
    public static synchronized void markHandled(Context c, String doseId) {
        try {
            JSONObject o = new JSONObject(prefs(c).getString(KEY_HANDLED, "{}"));
            long cutoff = System.currentTimeMillis() - 2L * 24 * 60 * 60_000;
            JSONObject keep = new JSONObject();
            for (Iterator<String> it = o.keys(); it.hasNext(); ) {
                String k = it.next();
                if (o.optLong(k) > cutoff) keep.put(k, o.optLong(k));
            }
            keep.put(doseId, System.currentTimeMillis());
            prefs(c).edit().putString(KEY_HANDLED, keep.toString()).commit();
        } catch (JSONException ignored) {
            // best effort
        }
    }

    // ---- Doses recorded on an alarm without a connection, until the app adds them to its own list ----

    public static synchronized void recordOffline(Context c, String doseId) {
        try {
            JSONArray waiting = new JSONArray(prefs(c).getString(KEY_OFFLINE, "[]"));
            waiting.put(new JSONObject().put("doseId", doseId).put("at", Instant.now().toString()));
            prefs(c).edit().putString(KEY_OFFLINE, waiting.toString()).commit();
        } catch (JSONException ignored) {
            // both values are valid JSON
        }
    }

    /** Hands the recorded doses over once. */
    public static synchronized JSONArray takeOffline(Context c) {
        String waiting = prefs(c).getString(KEY_OFFLINE, "[]");
        prefs(c).edit().remove(KEY_OFFLINE).commit();
        try {
            return new JSONArray(waiting);
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    /** The app's own list is newer than the server's, so alarms must not be refreshed from the server. */
    public static boolean ownPlan(Context c) { return prefs(c).getBoolean("ownPlan", false); }

    /** Until when the app planned alarms, or 0 if it never did. */
    public static long plannedUntil(Context c) { return prefs(c).getLong("plannedUntil", 0); }

    public static void setPlannedUntil(Context c, long at) { prefs(c).edit().putLong("plannedUntil", at).apply(); }

    static long lastWarned(Context c) { return prefs(c).getLong("lastWarned", 0); }

    static void setLastWarned(Context c, long at) { prefs(c).edit().putLong("lastWarned", at).apply(); }

    /** Time zone a patient's doses are planned in. */
    static TimeZone zone(Context c, String patientId) {
        try {
            String id = new JSONObject(prefs(c).getString("zones", "{}")).optString(patientId);
            return id.isEmpty() ? TimeZone.getDefault() : TimeZone.getTimeZone(id);
        } catch (JSONException e) {
            return TimeZone.getDefault();
        }
    }

    public static void setZones(Context c, JSONObject zones) { prefs(c).edit().putString("zones", zones.toString()).apply(); }

    public static void setOwnPlan(Context c, boolean own) { prefs(c).edit().putBoolean("ownPlan", own).apply(); }

    // ---- Settings shared with the web app ----

    public static String tone(Context c) { return prefs(c).getString("tone", "chime"); }

    public static boolean vibrate(Context c) { return prefs(c).getBoolean("vibrate", true); }

    public static String alertMode(Context c) { return prefs(c).getString("alertMode", "alarm"); }

    public static int leadMinutes(Context c) { return prefs(c).getInt("leadMinutes", 0); }

    public static int repeatMinutes(Context c) { return prefs(c).getInt("repeatMinutes", 5); }

    public static boolean finalAlert(Context c) { return prefs(c).getBoolean("finalAlert", true); }

    public static void saveSettings(Context c, String tone, boolean vibrate, String alertMode, int lead, int repeat, boolean finalAlert) {
        prefs(c).edit()
            .putString("tone", tone)
            .putBoolean("vibrate", vibrate)
            .putString("alertMode", alertMode)
            .putInt("leadMinutes", lead)
            .putInt("repeatMinutes", repeat)
            .putBoolean("finalAlert", finalAlert)
            .apply();
    }

    private static boolean save(Context c, List<JSONObject> list) {
        Collections.sort(list, (a, b) -> Long.compare(a.optLong("at"), b.optLong("at")));
        JSONArray arr = new JSONArray();
        for (JSONObject a : list) arr.put(a);
        String next = arr.toString();
        if (next.equals(prefs(c).getString(KEY_ALARMS, "[]"))) return false;
        prefs(c).edit().putString(KEY_ALARMS, next).commit();
        return true;
    }

    private static SharedPreferences prefs(Context c) {
        return TendedPrefs.alarms(c);
    }
}
