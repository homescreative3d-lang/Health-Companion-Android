package app.tended.care.alarms;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.widget.Toast;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import app.tended.care.MainActivity;

/** Handles the Taken / Snooze / Dismiss buttons on a ringing alarm notification. */
public class AlarmActionReceiver extends BroadcastReceiver {
    public static final String ACTION_TAKEN = "app.tended.care.action.ALARM_TAKEN";
    public static final String ACTION_SNOOZE = "app.tended.care.action.ALARM_SNOOZE";
    public static final String ACTION_DISMISS = "app.tended.care.action.ALARM_DISMISS";
    public static final String EXTRA_DOSE = "doseId";

    @Override
    public void onReceive(Context context, Intent intent) {
        int id = intent.getIntExtra(AlarmScheduler.EXTRA_ID, 0);
        String doseId = intent.getStringExtra(EXTRA_DOSE);
        String action = intent.getAction();
        AlarmScheduler.stopRinging(context, id);
        if (ACTION_SNOOZE.equals(action)) {
            DoseActions.snooze(context, AlarmStore.get(context, id));
            Toast.makeText(context, "Snoozed for 5 minutes", Toast.LENGTH_SHORT).show();
        } else if (ACTION_TAKEN.equals(action) && doseId != null) {
            PendingResult pending = goAsync();
            DoseActions.markTaken(context, doseId, (ok, message) -> {
                if (ok) Toast.makeText(context, message, Toast.LENGTH_SHORT).show();
                else notifyFailure(context, id, message);
                pending.finish();
            });
        }
    }

    /** Android blocks opening screens from a notification button, so failures become a tappable notification. */
    private static void notifyFailure(Context c, int id, String message) {
        String ch = "tended_actions";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm.getNotificationChannel(ch) == null)
                nm.createNotificationChannel(new NotificationChannel(ch, "Dose actions", NotificationManager.IMPORTANCE_DEFAULT));
        }
        PendingIntent open = PendingIntent.getActivity(
            c, id, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            NotificationManagerCompat.from(c).notify(id, new NotificationCompat.Builder(c, ch)
                .setSmallIcon(AlarmScheduler.smallIcon(c))
                .setContentTitle("Dose not recorded")
                .setContentText(message)
                .setContentIntent(open)
                .setAutoCancel(true)
                .build());
        } catch (SecurityException ignored) {
            // no notification permission
        }
    }
}
