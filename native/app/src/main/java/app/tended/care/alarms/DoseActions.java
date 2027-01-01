package app.tended.care.alarms;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import app.tended.care.Api;
import app.tended.care.TendedPrefs;
import java.io.IOException;
import org.json.JSONException;
import org.json.JSONObject;

/** Dose actions taken straight from an alarm, without opening the app. */
public final class DoseActions {
    public interface Callback {
        void done(boolean ok, String message);
    }

    private DoseActions() {}

    /** Records the dose as taken, on this phone when there is no connection (off the main thread); callback runs on the main thread. */
    public static void markTaken(Context context, String doseId, Callback cb) {
        Context c = context.getApplicationContext();
        Handler main = new Handler(Looper.getMainLooper());
        new Thread(() -> {
            boolean ok = false;
            String msg;
            if (!TendedPrefs.isUnlocked(c)) {
                msg = "Unlock your phone and open Tended to record this dose.";
            } else {
                try {
                    if (AlarmStore.ownPlan(c)) AlarmStore.recordOffline(c, doseId);
                    else Api.post(c, "/doses/" + doseId + "/taken", null);
                    ok = true;
                    msg = "Marked as taken";
                } catch (Api.AuthException e) {
                    AlarmStore.recordOffline(c, doseId);
                    ok = true;
                    msg = "Marked as taken. Sign in to Tended to share it.";
                } catch (Api.RefusedException e) {
                    msg = "Couldn't record the dose. Open Tended to mark it.";
                } catch (IOException e) {
                    // No connection: keep it with its time. The app adds it when it opens.
                    AlarmStore.recordOffline(c, doseId);
                    ok = true;
                    msg = "Marked as taken. Open Tended when you're online to share it.";
                }
                if (ok) {
                    AlarmStore.markHandled(c, doseId);
                    AlarmStore.removeDose(c, doseId);
                    AlarmScheduler.rescheduleAll(c);
                }
            }
            final boolean result = ok;
            final String text = msg;
            main.post(() -> cb.done(result, text));
        }, "tended-mark-taken").start();
    }

    /** Rings again in five minutes. */
    public static void snooze(Context c, JSONObject a) {
        if (a == null) return;
        long at = System.currentTimeMillis() + 5 * 60_000;
        try {
            JSONObject s = new JSONObject(a.toString())
                .put("id", AlarmStore.slotId(a.optString("doseId") + "|snooze", at))
                .put("at", at)
                .put("kind", "test".equals(a.optString("kind")) ? "test" : "due")
                .put("source", "snooze");
            AlarmStore.add(c, s);
            AlarmScheduler.rescheduleAll(c);
        } catch (JSONException ignored) {
            // unreachable
        }
    }
}
