package app.tended.care.alarms;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import app.tended.care.Api;
import app.tended.care.TendedPrefs;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

/** Dose actions taken straight from an alarm, without opening the app. */
public final class DoseActions {
    public interface Callback {
        void done(boolean ok, String message);
    }

    private static final long SNOOZE_MS = 5 * 60_000;

    private DoseActions() {}

    /**
     * Records the doses that are due as taken, on this phone when there is no connection (off the main
     * thread); callback runs on the main thread. The ringing stops at once.
     */
    public static void markTaken(Context context, List<JSONObject> shown, Callback cb) {
        Context c = context.getApplicationContext();
        List<String> doses = new ArrayList<>();
        for (JSONObject a : shown) if ("due".equals(a.optString("kind", "due"))) doses.add(a.optString("doseId"));
        AlarmScheduler.stop(c, ids(shown));
        Handler main = new Handler(Looper.getMainLooper());
        new Thread(() -> {
            String msg = doses.size() > 1 ? doses.size() + " doses marked as taken" : "Marked as taken";
            int failed = 0;
            for (String doseId : doses) {
                if (!TendedPrefs.isUnlocked(c)) {
                    msg = "Unlock your phone and open Tended to record this.";
                    failed++;
                    continue;
                }
                try {
                    if (AlarmStore.ownPlan(c)) AlarmStore.recordOffline(c, doseId);
                    else Api.post(c, "/doses/" + doseId + "/taken", null);
                } catch (Api.AuthException e) {
                    AlarmStore.recordOffline(c, doseId);
                    msg = "Marked as taken. Sign in to Tended to share it.";
                } catch (Api.RefusedException e) {
                    msg = "Couldn't record " + (doses.size() > 1 ? "every dose" : "the dose") + ". Open Tended to mark it.";
                    failed++;
                    continue;
                } catch (IOException e) {
                    // No connection: keep it with its time. The app adds it when it opens.
                    AlarmStore.recordOffline(c, doseId);
                    msg = "Marked as taken. Open Tended when you're online to share it.";
                }
                AlarmStore.markHandled(c, doseId);
                AlarmStore.removeDose(c, doseId);
            }
            AlarmScheduler.rescheduleAll(c);
            final boolean result = failed == 0;
            final String text = msg;
            main.post(() -> cb.done(result, text));
        }, "tended-mark-taken").start();
    }

    /** Silent now, and rings again in five minutes. Nothing else rings for these doses in between. */
    public static void snooze(Context c, List<JSONObject> shown) {
        long at = System.currentTimeMillis() + SNOOZE_MS;
        for (JSONObject a : shown) {
            try {
                skip(c, a.optString("doseId"), at);
                String kind = a.optString("kind", "due");
                AlarmStore.add(c, new JSONObject(a.toString())
                    .put("id", AlarmStore.slotId(a.optString("doseId") + "|snooze", at))
                    .put("at", at)
                    .put("kind", "before".equals(kind) && at >= a.optLong("due") ? "due" : kind)
                    .put("source", "snooze"));
            } catch (JSONException ignored) {
                // unreachable
            }
        }
        AlarmScheduler.stop(c, ids(shown));
        AlarmScheduler.rescheduleAll(c);
    }

    /** Silent now. An early reminder's repeats stop too, but the dose still rings at its own time. */
    public static void dismiss(Context c, List<JSONObject> shown) {
        for (JSONObject a : shown)
            skip(c, a.optString("doseId"), "before".equals(a.optString("kind")) ? a.optLong("due") - 1 : System.currentTimeMillis());
        AlarmScheduler.stop(c, ids(shown));
        AlarmScheduler.rescheduleAll(c);
    }

    /** Leaves out the dose's reminders up to a moment, also after the schedule is fetched again. */
    private static void skip(Context c, String doseId, long until) {
        for (JSONObject a : AlarmStore.all(c))
            if (doseId.equals(a.optString("doseId")) && a.optLong("at") <= until) AlarmStore.markFired(c, a.optInt("id"));
    }

    private static List<String> ids(List<JSONObject> shown) {
        List<String> out = new ArrayList<>();
        for (JSONObject a : shown) out.add(a.optString("doseId"));
        return out;
    }
}
