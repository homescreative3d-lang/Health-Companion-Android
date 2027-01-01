package app.tended.care;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import app.tended.care.alarms.AlarmScheduler;
import app.tended.care.alarms.DoseSync;
import app.tended.care.update.UpdateManager;

/**
 * Background work that runs even when Tended is closed:
 * - every hour: register the next alarms with Android, and refresh today's and tomorrow's from the
 *   server when there is a connection;
 * - every 6 hours: check for an app update and install it when auto-update is on.
 */
public class TendedJobService extends JobService {
    static final int JOB_SYNC = 41_001;
    static final int JOB_UPDATE = 41_002;
    static final int JOB_SYNC_NOW = 41_003;
    private static final long HOUR = 60L * 60_000;

    /** Registers the periodic jobs (no-op when already registered). */
    public static void scheduleAll(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js == null) return;
        ComponentName svc = new ComponentName(c, TendedJobService.class);
        // Earlier versions only ran this with a connection, so an old registration is replaced.
        JobInfo sync = pending(js, JOB_SYNC);
        if (sync == null || sync.getNetworkType() != JobInfo.NETWORK_TYPE_NONE) {
            js.schedule(new JobInfo.Builder(JOB_SYNC, svc)
                .setPeriodic(HOUR)
                .setPersisted(true)
                .build());
        }
        if (pending(js, JOB_UPDATE) == null) {
            js.schedule(new JobInfo.Builder(JOB_UPDATE, svc)
                .setPeriodic(UpdateManager.CHECK_INTERVAL_MS)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .build());
        }
    }

    /** Runs an alarm sync as soon as the network allows. */
    public static void syncSoon(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js == null) return;
        js.schedule(new JobInfo.Builder(JOB_SYNC_NOW, new ComponentName(c, TendedJobService.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setOverrideDeadline(15 * 60_000)
            .build());
    }

    private static JobInfo pending(JobScheduler js, int id) {
        for (JobInfo j : js.getAllPendingJobs()) if (j.getId() == id) return j;
        return null;
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        Context c = getApplicationContext();
        new Thread(() -> {
            try {
                if (params.getJobId() == JOB_UPDATE) UpdateManager.backgroundCheck(c);
                else {
                    // First from what the phone already has, so no connection is needed to keep ringing.
                    AlarmScheduler.rescheduleAll(c);
                    DoseSync.run(c);
                    AlarmScheduler.warnIfRunningOut(c);
                }
            } catch (RuntimeException ignored) {
                // never crash the app from background work
            }
            jobFinished(params, false);
        }, "tended-job-" + params.getJobId()).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true; // retry later
    }
}
