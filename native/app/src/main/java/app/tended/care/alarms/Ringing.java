package app.tended.care.alarms;

import android.content.Context;
import app.tended.care.TendedPrefs;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The reminders a person is being shown right now, one for each dose.
 *
 * They are kept apart from the schedule because the schedule is replaced right after every alarm and
 * then holds only later ones. Taken, Snooze and Dismiss work from this list.
 */
final class Ringing {
    private static final String KEY = "ringing";
    private static final long KEEP_MS = 26L * 60 * 60_000;

    private Ringing() {}

    /** Adds a reminder. A later one for the same dose takes the place of the earlier one. */
    static synchronized void add(Context c, JSONObject alarm, boolean loud) {
        List<JSONObject> list = without(c, Collections.singletonList(alarm.optString("doseId")));
        try {
            list.add(new JSONObject(alarm.toString()).put("rangAt", System.currentTimeMillis()).put("loud", loud ? 1 : 0));
        } catch (JSONException ignored) {
            // unreachable: a copy of valid JSON
        }
        save(c, list);
    }

    /** What the ringing alarm is about. Empty once it was answered or stopped by itself. */
    static synchronized List<JSONObject> loud(Context c) {
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject a : all(c))
            if (a.optLong("loud") == 1 && a.optLong("rangAt") > System.currentTimeMillis() - AlarmScheduler.RING_TIMEOUT_MS) out.add(a);
        return out;
    }

    /** The shown reminders of these doses. */
    static synchronized List<JSONObject> of(Context c, Collection<String> doses) {
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject a : all(c)) if (doses.contains(a.optString("doseId"))) out.add(a);
        return out;
    }

    static synchronized void remove(Context c, Collection<String> doses) {
        save(c, without(c, doses));
    }

    static synchronized void clear(Context c) {
        TendedPrefs.alarms(c).edit().remove(KEY).commit();
    }

    private static List<JSONObject> without(Context c, Collection<String> doses) {
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject a : all(c)) if (!doses.contains(a.optString("doseId"))) out.add(a);
        return out;
    }

    private static List<JSONObject> all(Context c) {
        List<JSONObject> out = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(TendedPrefs.alarms(c).getString(KEY, "[]"));
            long cutoff = System.currentTimeMillis() - KEEP_MS;
            for (int i = 0; i < arr.length(); i++) if (arr.getJSONObject(i).optLong("rangAt") > cutoff) out.add(arr.getJSONObject(i));
        } catch (JSONException ignored) {
            // corrupt storage: start fresh
        }
        return out;
    }

    private static void save(Context c, List<JSONObject> list) {
        TendedPrefs.alarms(c).edit().putString(KEY, AlarmScheduler.toArray(list).toString()).commit();
    }
}
