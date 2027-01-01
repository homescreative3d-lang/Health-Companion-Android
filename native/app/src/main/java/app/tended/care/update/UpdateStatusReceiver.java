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
            UpdateManager.set(c, UpdateManager.Step.CONFIRM, "Android asks you to confirm the update.");
            // Also when its window opens now: on some phones it doesn't, and this is the way back to it.
            UpdateManager.notifyUser(c, "Tended " + UpdateManager.newVersion(c) + " is ready", "Tap to install it",
                PendingIntent.getActivity(c, 3, confirm, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
            if (!AppVisibility.isForeground()) return;
            try {
                c.startActivity(confirm);
            } catch (RuntimeException ignored) {
                // the notification is there
            }
        } else if (status == PackageInstaller.STATUS_SUCCESS) {
            UpdateManager.cancelNotice(c);
            UpdateManager.set(c, UpdateManager.Step.NONE, "Tended is up to date.");
        } else {
            UpdateManager.cancelNotice(c);
            if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
                UpdateManager.set(c, UpdateManager.Step.AVAILABLE, "Not installed yet. The update is downloaded and ready.");
                return;
            }
            String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            if (status == PackageInstaller.STATUS_FAILURE_CONFLICT)
                UpdateManager.fail(c, "Android can't replace this Tended with the new one. Uninstall it once, then install the new one.");
            else if (status == PackageInstaller.STATUS_FAILURE_STORAGE) UpdateManager.fail(c, "There isn't enough free space on this phone.");
            else if (status == PackageInstaller.STATUS_FAILURE_BLOCKED) UpdateManager.fail(c, "This phone blocked the update. Check its security or Play Protect message.");
            else UpdateManager.fail(c, "The update didn't install" + (msg == null ? "." : ": " + msg));
        }
    }
}
