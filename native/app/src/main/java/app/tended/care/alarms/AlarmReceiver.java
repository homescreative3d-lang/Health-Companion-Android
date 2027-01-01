package app.tended.care.alarms;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import app.tended.care.TendedJobService;
import app.tended.care.TendedPrefs;
import java.util.List;
import org.json.JSONObject;

/**
 * Fired by AlarmManager at a reminder slot. Rings everything that is due by now, not only the slot
 * Android named: medicines often share a time, and each should ring even if its own signal is late.
 */
public class AlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        List<JSONObject> due = AlarmStore.takeDue(context);
        if (due.isEmpty()) return;
        AlarmScheduler.remind(context, due);
        AlarmScheduler.rescheduleAll(context); // moves the next ones up, with or without a connection
        // Top up the schedule (e.g. tomorrow's doses) while the phone is awake.
        if (TendedPrefs.isUnlocked(context)) TendedJobService.syncSoon(context);
    }
}
