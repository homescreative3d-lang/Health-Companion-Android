package app.tended.care.update;

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import app.tended.care.TendedPrefs;

/** Android finished downloading an update, possibly with Tended closed: install it. */
public class DownloadReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (!DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) return;
        Context c = context.getApplicationContext();
        if (intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) != TendedPrefs.updates(c).getLong("downloadId", -2)) return;
        PendingResult pending = goAsync();
        new Thread(() -> {
            try {
                UpdateManager.downloaded(c);
            } finally {
                pending.finish();
            }
        }, "tended-update-install").start();
    }
}
