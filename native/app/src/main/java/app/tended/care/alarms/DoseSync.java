package app.tended.care.alarms;

import android.content.Context;
import android.content.SharedPreferences;
import app.tended.care.Api;
import app.tended.care.TendedPrefs;
import java.io.IOException;
import java.text.DateFormat;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Fetches upcoming doses straight from the API and refreshes the on-device alarm schedule, so
 * alarms keep coming for today and tomorrow even if the app is not opened. Same reminder cadence
 * as the web app: first alert N minutes before, repeats every M minutes, final alert on time.
 */
public final class DoseSync {
    private static final List<String> DONE = Arrays.asList("taken", "skipped", "rescheduled");

    private DoseSync() {}

    /** Syncs today and tomorrow. Call off the main thread. Returns false if nothing could be fetched. */
    public static synchronized boolean run(Context c) {
        if (!TendedPrefs.isSignedIn(c) || AlarmStore.ownPlan(c)) return false;
        SharedPreferences session = TendedPrefs.session(c);
        String[] patients = session.getString("patientIds", "").split(",");
        Calendar cal = Calendar.getInstance();
        String today = iso(cal);
        cal.add(Calendar.DAY_OF_MONTH, 1);
        String tomorrow = iso(cal);

        renewSession(c);
        List<String> synced = new ArrayList<>();
        List<JSONObject> items = new ArrayList<>();
        List<String> recorded = new ArrayList<>();
        try {
            for (String date : new String[] {today, tomorrow}) {
                List<JSONObject> forDate = new ArrayList<>();
                boolean ok = true;
                for (String p : patients) {
                    String path = "/doses?date=" + date + (p.isEmpty() ? "" : "&patientId=" + p);
                    try {
                        JSONArray doses = new JSONArray(Api.get(c, path));
                        for (int i = 0; i < doses.length(); i++) {
                            JSONObject d = doses.getJSONObject(i);
                            if (DONE.contains(d.optString("status"))) recorded.add(d.optString("id"));
                            else slots(c, d, date, forDate);
                        }
                    } catch (Api.AuthException e) {
                        throw e;
                    } catch (IOException | JSONException e) {
                        ok = false; // keep the previous schedule for this date
                    }
                }
                if (ok) {
                    synced.add(date);
                    items.addAll(forDate);
                }
            }
        } catch (Api.AuthException e) {
            return false; // keep what we have; the app will ask the user to sign in again
        }
        if (synced.isEmpty()) return false;
        AlarmStore.replaceForDates(c, synced, items);
        AlarmScheduler.recorded(c, recorded);
        AlarmScheduler.rescheduleAll(c);
        TendedPrefs.alarms(c).edit().putLong("lastSync", System.currentTimeMillis()).apply();
        return true;
    }

    /** Keeps the session alive on a phone where the app itself is rarely opened. */
    private static void renewSession(Context c) {
        SharedPreferences session = TendedPrefs.session(c);
        long now = System.currentTimeMillis();
        if (now - session.getLong("renewedAt", 0) < 3L * 24 * 60 * 60_000) return;
        try {
            String token = new JSONObject(Api.post(c, "/auth/renew", null)).optString("token");
            if (!token.isEmpty()) session.edit().putString("token", token).putLong("renewedAt", now).apply();
        } catch (IOException | JSONException ignored) {
            // the current session still works, or the doses request will say so
        }
    }

    private static void slots(Context c, JSONObject d, String date, List<JSONObject> out) throws JSONException {
        String doseId = d.optString("id");
        if (doseId.isEmpty() || AlarmStore.isHandled(c, doseId)) return;
        String doseDate = d.isNull("date") ? date : d.optString("date", date);
        long due = parse(doseDate, d.optString("time"), AlarmStore.zone(c, d.optString("patientId")));
        if (due <= 0) return;

        int lead = AlarmStore.leadMinutes(c);
        int repeat = Math.max(1, AlarmStore.repeatMinutes(c));
        List<Long> at = new ArrayList<>();
        if (lead > 0) for (long t = due - lead * 60_000L; t < due; t += repeat * 60_000L) at.add(t);
        if (AlarmStore.finalAlert(c) || lead == 0) at.add(due);

        String med = d.optString("medName", "Medicine");
        String amount = d.optString("doseAmount", "");
        String patient = d.optString("patientName", "");
        String time = DateFormat.getTimeInstance(DateFormat.SHORT).format(new Date(due));
        long now = System.currentTimeMillis();
        for (long t : at) {
            if (t <= now) continue;
            out.add(new JSONObject()
                .put("id", AlarmStore.slotId(doseId, t))
                .put("at", t)
                .put("due", due)
                .put("doseId", doseId)
                .put("date", doseDate)
                .put("kind", t < due ? "before" : "due")
                .put("title", "⏰ " + med + (amount.isEmpty() ? "" : ": take " + amount))
                .put("body", (patient.isEmpty() ? "" : patient + " · ") + (t < due ? "Coming up at " : "Due now ") + time));
        }
    }

    private static String iso(Calendar cal) {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(cal.getTime());
    }

    /** The moment of a `YYYY-MM-DD` date and `HH:mm` time in a zone, or -1. */
    static long parse(String date, String time, TimeZone zone) {
        try {
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US);
            f.setTimeZone(zone);
            Date d = f.parse(date + " " + time);
            return d == null ? -1 : d.getTime();
        } catch (java.text.ParseException e) {
            return -1;
        }
    }
}
