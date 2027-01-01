package app.tended.care;

import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.net.Uri;
import android.util.Base64;
import androidx.core.content.FileProvider;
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
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.lang.ref.WeakReference;

/**
 * Bridge between the Tended web app and Android: hands the alarm schedule and session to the
 * native layer (stored on the device) and opens native screens.
 */
@CapacitorPlugin(name = "TendedNative")
public class TendedNativePlugin extends Plugin {
    /** The page that is open now, if any. */
    private static WeakReference<TendedNativePlugin> open = new WeakReference<>(null);

    @Override
    public void load() {
        open = new WeakReference<>(this);
    }

    /** Asks the open page to send what it recorded to the server. False when no page is open. */
    static boolean syncNow() {
        TendedNativePlugin p = open.get();
        if (p == null || p.getBridge() == null) return false;
        p.getBridge().executeOnMainThread(() -> p.getBridge().getWebView().evaluateJavascript("window.tendedSync && window.tendedSync()", null));
        return true;
    }

    /** How many changes are only on this phone. */
    @PluginMethod
    public void setWaiting(PluginCall call) {
        UpdateManager.setWaiting(getContext(), call.getInt("count", 0));
        call.resolve();
    }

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
        AlarmScheduler.stopAll(c);
        AlarmScheduler.rescheduleAll(c);
        call.resolve();
    }

    /**
     * Replaces the alarms for the given dates with the web app's latest schedule.
     * Options: alarms[], dates[], tone, vibrate, alertMode, leadMinutes, repeatMinutes,
     * finalNotificationEnabled, patientIds[], ownPlan, plannedUntil, zones, apiBase, token,
     * recorded[] (doses already taken or skipped, which go quiet).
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

            Long until = call.getLong("plannedUntil");
            if (until != null) AlarmStore.setPlannedUntil(c, until);
            JSObject zones = call.getObject("zones");
            if (zones != null) AlarmStore.setZones(c, zones);
            AlarmStore.setOwnPlan(c, Boolean.TRUE.equals(call.getBoolean("ownPlan", false)));
            JSArray datesArr = call.getArray("dates", new JSArray());
            List<String> dates = new ArrayList<>();
            for (int i = 0; i < datesArr.length(); i++) dates.add(datesArr.optString(i));

            List<JSONObject> items = new ArrayList<>();
            JSONArray arr = call.getArray("alarms", new JSArray());
            for (int i = 0; i < arr.length(); i++) {
                JSONObject a = arr.getJSONObject(i);
                if (!AlarmStore.isHandled(c, a.optString("doseId"))) items.add(a);
            }
            boolean changed = !settingsBefore.equals(AlarmStore.tone(c) + AlarmStore.vibrate(c) + AlarmStore.alertMode(c));
            if (AlarmStore.replaceForDates(c, dates, items)) {
                changed = true;
            }
            List<String> recorded = new ArrayList<>();
            JSArray done = call.getArray("recorded", new JSArray());
            for (int i = 0; i < done.length(); i++) recorded.add(done.optString(i));
            changed |= AlarmScheduler.recorded(c, recorded);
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

    /** Doses marked as taken on an alarm while there was no connection. Each is handed over once. */
    @PluginMethod
    public void takeAlarmRecords(PluginCall call) {
        call.resolve(new JSObject().put("doses", AlarmStore.takeOffline(getContext())));
    }

    /** Whether the phone itself is set to dark. */
    @PluginMethod
    public void getAppearance(PluginCall call) {
        int night = getContext().getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        call.resolve(new JSObject().put("dark", night == Configuration.UI_MODE_NIGHT_YES));
    }

    /** Matches the status and navigation bars to the page, and remembers it for the next start. */
    @PluginMethod
    public void setAppearance(PluginCall call) {
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        TendedPrefs.ui(getContext()).edit().putBoolean("dark", dark).apply();
        getActivity().runOnUiThread(() -> {
            if (getActivity() instanceof MainActivity) ((MainActivity) getActivity()).applyAppearance(dark);
            call.resolve();
        });
    }

    /** Opens Android's share sheet with text. */
    @PluginMethod
    public void shareText(PluginCall call) {
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain")
            .putExtra(Intent.EXTRA_SUBJECT, call.getString("title", ""))
            .putExtra(Intent.EXTRA_TEXT, call.getString("text", ""));
        getActivity().startActivity(Intent.createChooser(send, call.getString("title", "")));
        call.resolve();
    }

    /**
     * Opens Android's share sheet with a file. The file waits in the app's private cache, and the
     * chosen app may read only that file. Earlier ones are removed, as they hold health details.
     */
    @PluginMethod
    public void shareFile(PluginCall call) {
        String name = new File(call.getString("name", "")).getName();
        if (name.isEmpty() || name.startsWith(".")) {
            call.reject("The file has no name.");
            return;
        }
        try {
            File folder = new File(getContext().getCacheDir(), "shared");
            if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("No space");
            File[] old = folder.listFiles();
            if (old != null) for (File f : old) f.delete();
            File file = new File(folder, name);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND).setType(call.getString("mime", "application/octet-stream"))
                .putExtra(Intent.EXTRA_STREAM, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri(name, uri));
            getActivity().startActivity(Intent.createChooser(send, name));
            call.resolve();
        } catch (IOException | IllegalArgumentException e) {
            call.reject("The file couldn't be shared. Check the phone's free space.", e);
        }
    }

    /** Google's account picker. Resolves with {@code credential}, or nothing when the person closes it. */
    @PluginMethod
    public void googleSignIn(PluginCall call) {
        String clientId = call.getString("clientId", "");
        if (clientId == null || clientId.isEmpty()) {
            call.reject("Google sign-in isn't set up.");
            return;
        }
        getActivity().runOnUiThread(() -> GoogleSignIn.start(getActivity(), clientId, new GoogleSignIn.Callback() {
            @Override
            public void signedIn(String idToken) {
                call.resolve(new JSObject().put("credential", idToken));
            }

            @Override
            public void cancelled() {
                call.resolve(new JSObject());
            }

            @Override
            public void failed(String message) {
                call.reject(message);
            }
        }));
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
        ret.put("updateStep", UpdateManager.step(c).name());
        ret.put("updateStatus", UpdateManager.lastStatus(c));
        ret.put("problems", Reliability.problems(c));
        JSONObject next = AlarmScheduler.next(c);
        if (next != null) ret.put("nextAlarmAt", next.optLong("at"));
        call.resolve(ret);
    }

    /** Looks for an update now. Downloads nothing. */
    @PluginMethod
    public void checkForUpdate(PluginCall call) {
        Context c = getContext().getApplicationContext();
        new Thread(() -> {
            UpdateManager.resume(c);
            UpdateManager.Step r = UpdateManager.check(c);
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
