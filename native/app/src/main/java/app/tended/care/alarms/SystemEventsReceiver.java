package app.tended.care.alarms;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import app.tended.care.TendedJobService;
import app.tended.care.TendedPrefs;
import app.tended.care.update.UpdateManager;

/**
 * Restores alarms whenever Android drops or shifts them: reboot (also before the first unlock),
 * app update, clock or time-zone change, and when exact-alarm access is granted. After a reboot
 * or update it also reports reminders that passed while the phone was off.
 */
public class SystemEventsReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction() == null ? "" : intent.getAction();
        boolean restart = action.endsWith("BOOT_COMPLETED")
            || action.equals("android.intent.action.QUICKBOOT_POWERON")
            || action.equals(Intent.ACTION_MY_PACKAGE_REPLACED);
        if (action.equals(Intent.ACTION_MY_PACKAGE_REPLACED)) UpdateManager.replaced(context);
        if (restart) AlarmScheduler.reportMissed(context);
        AlarmScheduler.rescheduleAll(context);
        if (TendedPrefs.isUnlocked(context)) {
            TendedJobService.scheduleAll(context);
            TendedJobService.syncSoon(context);
        }
    }
}
