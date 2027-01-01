package app.tended.care;

import android.Manifest;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import app.tended.care.alarms.AlarmScheduler;
import app.tended.care.alarms.AlarmStore;
import app.tended.care.update.UpdateManager;
import com.getcapacitor.BridgeActivity;

/** Native host for the complete Tended web experience. */
public class MainActivity extends BridgeActivity {
    private static final int APP_BACKGROUND = 0xFFF6F8FB;
    private static final int APP_BACKGROUND_DARK = 0xFF0B1B21;
    private static final long REMIND_AGAIN_MS = 3L * 24 * 60 * 60_000;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(TendedNativePlugin.class);
        super.onCreate(savedInstanceState);
        setUpSystemBars();
        setUpWebView();
        setUpBack();
        applyAppearance(TendedPrefs.ui(this).getBoolean("dark", false));

        // Make sure stored alarms are registered with Android and background work is scheduled,
        // even if the phone skipped a broadcast (e.g. app force-stopped and reopened).
        new Thread(() -> {
            AlarmScheduler.rescheduleAll(getApplicationContext());
            TendedJobService.scheduleAll(getApplicationContext());
        }, "tended-startup").start();
    }

    /**
     * Draws the web app between the status bar and the navigation bar (and above the keyboard)
     * with matching bars, instead of letting content slide underneath them. Android 15
     * forces edge-to-edge, so insets are applied explicitly on every version.
     */
    private void setUpSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);

        View content = findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(content, (v, insets) -> {
            Insets sys = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            v.setPadding(sys.left, sys.top, sys.right, Math.max(sys.bottom, ime.bottom));
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(content);
    }

    /** Colours everything around the page to match it, so a dark page has no white edges or flash. */
    void applyAppearance(boolean dark) {
        getWindow().getDecorView().setBackgroundColor(dark ? APP_BACKGROUND_DARK : APP_BACKGROUND);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(!dark);
        bars.setAppearanceLightNavigationBars(!dark);
        // No flash before the first paint.
        if (getBridge() != null) getBridge().getWebView().setBackgroundColor(dark ? APP_BACKGROUND_DARK : APP_BACKGROUND);
    }

    /** Back closes what is open, then goes to Today, and only from there leaves the app (see back.ts). */
    private void setUpBack() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() == null) {
                    moveTaskToBack(true);
                    return;
                }
                getBridge().getWebView().evaluateJavascript("window.tendedBack ? window.tendedBack() : false", done -> {
                    if (!"true".equals(done)) moveTaskToBack(true);
                });
            }
        });
    }

    private void setUpWebView() {
        if (getBridge() == null) return;
        WebView web = getBridge().getWebView();
        web.setOverScrollMode(View.OVER_SCROLL_NEVER); // no stretch/glow on an app-like UI
        WebSettings s = web.getSettings();
        // Respect the user's font size, but cap it so fixed-height bars and buttons don't break.
        if (s.getTextZoom() > 130) s.setTextZoom(130);
    }

    @Override
    public void onResume() {
        super.onResume();
        AppVisibility.resumed();
        requestNotificationPermissionOnce();
        if (!maybePromptAlarmSetup()) maybeAskToUpdate();
    }

    @Override
    public void onPause() {
        super.onPause();
        AppVisibility.paused();
    }

    private void requestNotificationPermissionOnce() {
        if (Build.VERSION.SDK_INT < 33) return;
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
        SharedPreferences ui = TendedPrefs.ui(this);
        if (ui.getBoolean("askedNotifications", false)) return;
        ui.edit().putBoolean("askedNotifications", true).apply();
        ActivityCompat.requestPermissions(this, new String[] {Manifest.permission.POST_NOTIFICATIONS}, 41);
    }

    /**
     * Once the user is signed in with alarms on, point out phone settings that would stop
     * alarms ringing (at most every few days, never on top of another dialog).
     */
    private boolean maybePromptAlarmSetup() {
        if (!TendedPrefs.isSignedIn(this) || "notification".equals(AlarmStore.alertMode(this))) return false;
        if (AlarmStore.all(this).isEmpty()) return false;
        SharedPreferences ui = TendedPrefs.ui(this);
        if (System.currentTimeMillis() - ui.getLong("alarmPromptAt", 0) < REMIND_AGAIN_MS) return false;
        int problems = Reliability.problems(this);
        if (problems == 0) return false;
        ui.edit().putLong("alarmPromptAt", System.currentTimeMillis()).apply();
        new AlertDialog.Builder(this)
            .setTitle("Make sure alarms always ring")
            .setMessage(problems == 1
                ? "One phone setting may stop medicine alarms from ringing on time or opening over other apps. It takes a few seconds to fix."
                : problems + " phone settings may stop medicine alarms from ringing on time or opening over other apps. They take a few seconds to fix.")
            .setPositiveButton("Review", (d, w) -> startActivity(new Intent(this, AppSettingsActivity.class)))
            .setNegativeButton("Later", null)
            .show();
        return true;
    }

    /** Offers a newer version, once a day at most. Nothing is downloaded before the person says yes. */
    private void maybeAskToUpdate() {
        Context app = getApplicationContext();
        new Thread(() -> {
            UpdateManager.resume(app);
            // Some phones stop the background check, so it is made up for here.
            if (System.currentTimeMillis() - UpdateManager.lastCheck(app) > UpdateManager.CHECK_INTERVAL_MS) UpdateManager.check(app);
            if (UpdateManager.shouldAsk(app)) runOnUiThread(() -> {
                if (isFinishing() || !AppVisibility.isForeground()) return;
                UpdateManager.asked(app);
                new AlertDialog.Builder(this)
                    .setTitle("Update Tended?")
                    .setMessage("Version " + UpdateManager.newVersion(app) + " is available. It downloads in the background, also when you close Tended.")
                    .setPositiveButton("Download and install", (d, w) -> {
                        AppSettingsActivity.agreed = true; // shows the progress, and Android's own question if there is one
                        startActivity(new Intent(this, AppSettingsActivity.class));
                    })
                    .setNegativeButton("Later", null)
                    .show();
            });
        }, "tended-update-offer").start();
    }
}
