package app.tended.care.update;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import app.tended.care.AppVisibility;

/** Receives the result of an update install and asks the user to confirm when Android requires it. */
public class UpdateStatusReceiver extends BroadcastReceiver {
    static final String ACTION = "app.tended.care.action.UPDATE_STATUS";

    @Override
    public void onReceive(Context c, Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            @SuppressWarnings("deprecation")
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm == null) return;
            confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            UpdateManager.setStatus(c, "Confirm the update to finish installing.", null);
            if (AppVisibility.isForeground()) {
                try {
                    c.startActivity(confirm);
                    return;
                } catch (RuntimeException ignored) {
                    // fall back to a notification
                }
            }
            UpdateManager.notifyUser(c, "Tended update ready", "Tap to install the new version",
                PendingIntent.getActivity(c, 3, confirm, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        } else if (status == PackageInstaller.STATUS_SUCCESS) {
            UpdateManager.setStatus(c, "Update installed.", null);
        } else {
            String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            String text = status == PackageInstaller.STATUS_FAILURE_ABORTED
                ? "Update cancelled. You can install it any time from App updates."
                : status == PackageInstaller.STATUS_FAILURE_CONFLICT || status == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE
                    ? "This update can't replace the installed app (it was signed with a different key). Uninstall and reinstall Tended once."
                    : "Update failed" + (msg == null ? "." : ": " + msg);
            UpdateManager.setStatus(c, text, null);
            if (!AppVisibility.isForeground()) UpdateManager.notifyUser(c, "Tended update didn't install", text, UpdateManager.settingsIntent(c));
        }
    }
}
