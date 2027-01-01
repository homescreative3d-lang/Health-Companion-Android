package app.tended.care.alarms;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import app.tended.care.TendedJobService;
import app.tended.care.TendedPrefs;
import org.json.JSONObject;

/** Fired by AlarmManager at a reminder slot; rings it unless it was recorded or cancelled meanwhile. */
public class AlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        int id = intent.getIntExtra(AlarmScheduler.EXTRA_ID, 0);
        JSONObject a = AlarmStore.get(context, id);
        if (a == null || AlarmStore.isFired(context, id) || AlarmStore.isHandled(context, a.optString("doseId"))) return;
        AlarmStore.markFired(context, id);
        AlarmScheduler.remind(context, a);
        AlarmScheduler.rescheduleAll(context); // moves the next ones up, with or without a connection
        // Top up the schedule (e.g. tomorrow's doses) while the phone is awake.
        if (TendedPrefs.isUnlocked(context)) TendedJobService.syncSoon(context);
    }
}
