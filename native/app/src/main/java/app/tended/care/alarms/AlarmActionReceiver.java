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
import java.util.Arrays;
import java.util.List;
import org.json.JSONObject;

/** Handles the Taken / Snooze / Dismiss buttons on a ringing alarm notification. */
public class AlarmActionReceiver extends BroadcastReceiver {
    public static final String ACTION_TAKEN = "app.tended.care.action.ALARM_TAKEN";
    public static final String ACTION_SNOOZE = "app.tended.care.action.ALARM_SNOOZE";
    public static final String ACTION_DISMISS = "app.tended.care.action.ALARM_DISMISS";
    public static final String EXTRA_DOSES = "doses";

    @Override
    public void onReceive(Context context, Intent intent) {
        String doses = intent.getStringExtra(EXTRA_DOSES);
        if (doses == null) return;
        List<String> ids = Arrays.asList(doses.split(","));
        List<JSONObject> shown = Ringing.of(context, ids);
        String action = intent.getAction();
        if (ACTION_SNOOZE.equals(action)) {
            DoseActions.snooze(context, shown);
            Toast.makeText(context, "Snoozed for 5 minutes", Toast.LENGTH_SHORT).show();
        } else if (ACTION_DISMISS.equals(action)) {
            DoseActions.dismiss(context, shown);
        } else if (ACTION_TAKEN.equals(action)) {
            PendingResult pending = goAsync();
            DoseActions.markTaken(context, shown, (ok, message) -> {
                if (ok) Toast.makeText(context, message, Toast.LENGTH_SHORT).show();
                else notifyFailure(context, AlarmStore.slotId(doses, 1), message);
                pending.finish();
            });
        }
    }

    /** Android blocks opening screens from a notification button, so failures become a tappable notification. */
    static void notifyFailure(Context c, int id, String message) {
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
