package app.tended.care;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.UserManager;

/**
 * On-device storage for the native layer.
 *
 * Alarm schedules live in device-protected storage so they can be restored right after a reboot,
 * before the phone is unlocked. The sign-in session lives in normal (credential-encrypted)
 * storage, which is only readable once the user has unlocked the phone.
 */
public final class TendedPrefs {
    private TendedPrefs() {}

    /** Session data: API base URL, access token and the patients the user acts for. */
    public static SharedPreferences session(Context c) {
        return c.getApplicationContext().getSharedPreferences("tended_session", Context.MODE_PRIVATE);
    }

    /** Alarm schedule, alarm tone and reminder timing (readable before first unlock). */
    public static SharedPreferences alarms(Context c) {
        return deviceProtected(c).getSharedPreferences("tended_alarms", Context.MODE_PRIVATE);
    }

    /** App update state and preferences. */
    public static SharedPreferences updates(Context c) {
        return c.getApplicationContext().getSharedPreferences("tended_updates", Context.MODE_PRIVATE);
    }

    /** UI state: which one-time prompts were shown. */
    public static SharedPreferences ui(Context c) {
        return c.getApplicationContext().getSharedPreferences("tended_ui", Context.MODE_PRIVATE);
    }

    public static Context deviceProtected(Context c) {
        Context app = c.getApplicationContext() != null ? c.getApplicationContext() : c;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) return app.createDeviceProtectedStorageContext();
        return app;
    }

    /** False between a reboot and the first unlock (credential storage not yet readable). */
    public static boolean isUnlocked(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return true;
        UserManager um = c.getSystemService(UserManager.class);
        return um == null || um.isUserUnlocked();
    }

    public static boolean isSignedIn(Context c) {
        return isUnlocked(c) && !session(c).getString("token", "").isEmpty();
    }
}
