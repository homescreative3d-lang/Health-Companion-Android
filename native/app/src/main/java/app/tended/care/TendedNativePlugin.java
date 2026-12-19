package app.tended.care;

import android.content.Context;
import android.content.Intent;
import app.tended.care.alarms.AlarmScheduler;
import app.tended.care.alarms.AlarmStore;
import app.tended.care.update.UpdateManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Bridge between the Tended web app and Android: hands the alarm schedule and session to the
 * native layer (stored on the device) and opens native screens.
 */
@CapacitorPlugin(name = "TendedNative")
public class TendedNativePlugin extends Plugin {

    /** Saves the signed-in session so alarms can be refreshed while the app is closed. */
    @PluginMethod
    public void setSession(PluginCall call) {
        Context c = getContext();
        String token = call.getString("token", "");
        TendedPrefs.session(c).edit().putString("token", token == null ? "" : token).apply();
        String apiBase = call.getString("apiBase");
        if (apiBase != null && !apiBase.isEmpty()) TendedPrefs.session(c).edit().putString("apiBase", apiBase).apply();
        TendedJobService.scheduleAll(c);
        call.resolve();
    }

    /** Signing out: forget the session and silence this account's alarms. */
    @PluginMethod
    public void clearSession(PluginCall call) {
        Context c = getContext();
        TendedPrefs.session(c).edit().remove("token").remove("patientIds").apply();
        AlarmStore.clear(c);
        AlarmScheduler.rescheduleAll(c);
        call.resolve();
    }

    /**
     * Replaces the alarms for the given dates with the web app's latest schedule.
     * Options: alarms[], dates[], tone, vibrate, alertMode, leadMinutes, repeatMinutes,
     * finalNotificationEnabled, patientIds[], apiBase, token.
     */
    @PluginMethod
    public void syncAlarms(PluginCall call) {
        Context c = getContext();
        try {
            String token = call.getString("token", "");
            String apiBase = call.getString("apiBase", "");
            if (token != null && !token.isEmpty()) TendedPrefs.session(c).edit().putString("token", token).apply();
            if (apiBase != null && !apiBase.isEmpty()) TendedPrefs.session(c).edit().putString("apiBase", apiBase).apply();

            JSArray ids = call.getArray("patientIds", new JSArray());
            Set<String> patients = new LinkedHashSet<>();
            for (int i = 0; i < ids.length(); i++) if (!ids.optString(i).isEmpty()) patients.add(ids.optString(i));
            if (!patients.isEmpty()) TendedPrefs.session(c).edit().putString("patientIds", join(patients)).apply();

            String alertMode = call.getString("alertMode", "alarm");
            String settingsBefore = AlarmStore.tone(c) + AlarmStore.vibrate(c) + AlarmStore.alertMode(c);
            AlarmStore.saveSettings(c,
                call.getString("tone", "chime"),
                Boolean.TRUE.equals(call.getBoolean("vibrate", true)),
                alertMode,
                call.getInt("leadMinutes", 0),
                call.getInt("repeatMinutes", 5),
                Boolean.TRUE.equals(call.getBoolean("finalNotificationEnabled", true)));

            JSArray datesArr = call.getArray("dates", new JSArray());
            List<String> dates = new ArrayList<>();
            for (int i = 0; i < datesArr.length(); i++) dates.add(datesArr.optString(i));

            List<JSONObject> items = new ArrayList<>();
            if (!"notification".equals(alertMode)) {
                JSONArray arr = call.getArray("alarms", new JSArray());
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject a = arr.getJSONObject(i);
                    if (AlarmStore.isHandled(c, a.optString("doseId"))) continue;
                    items.add(a);
                }
            }
            boolean changed = !settingsBefore.equals(AlarmStore.tone(c) + AlarmStore.vibrate(c) + AlarmStore.alertMode(c));
            if ("notification".equals(alertMode)) {
                AlarmStore.clear(c);
                changed = true;
            } else if (AlarmStore.replaceForDates(c, dates, items)) {
                changed = true;
            }
            // The web app syncs every 30 s while open; only touch AlarmManager when something changed.
            int scheduled = changed ? AlarmScheduler.rescheduleAll(c) : AlarmScheduler.scheduledCount(c);
            TendedJobService.scheduleAll(c);

            JSObject ret = new JSObject();
            ret.put("scheduled", scheduled);
            ret.put("problems", Reliability.problems(c));
            call.resolve(ret);
        } catch (JSONException e) {
            call.reject("Invalid alarm schedule", e);
        }
    }

    /** Opens the native "App updates & alarms" screen. */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        getContext().startActivity(new Intent(getContext(), AppSettingsActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        call.resolve();
    }

    /** Version, update and alarm-reliability status for the web UI. */
    @PluginMethod
    public void getStatus(PluginCall call) {
        Context c = getContext();
        JSObject ret = new JSObject();
        ret.put("versionName", UpdateManager.installedVersionName(c));
        ret.put("versionCode", UpdateManager.installedVersionCode(c));
        ret.put("autoUpdate", UpdateManager.autoUpdate(c));
        ret.put("updateStatus", UpdateManager.lastStatus(c));
        ret.put("problems", Reliability.problems(c));
        JSONObject next = AlarmScheduler.next(c);
        if (next != null) ret.put("nextAlarmAt", next.optLong("at"));
        call.resolve(ret);
    }

    /** Checks for (and installs) an update now. */
    @PluginMethod
    public void checkForUpdate(PluginCall call) {
        Context c = getContext().getApplicationContext();
        new Thread(() -> {
            UpdateManager.Result r = UpdateManager.checkAndInstall(c, true, null);
            JSObject ret = new JSObject();
            ret.put("result", r.name());
            ret.put("message", UpdateManager.lastStatus(c));
            call.resolve(ret);
        }, "tended-update-js").start();
    }

    private static String join(Set<String> s) {
        StringBuilder sb = new StringBuilder();
        for (String v : s) {
            if (sb.length() > 0) sb.append(',');
            sb.append(v);
        }
        return sb.toString();
    }
}
