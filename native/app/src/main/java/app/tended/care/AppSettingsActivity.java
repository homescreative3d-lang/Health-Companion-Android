package app.tended.care;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.format.DateUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;
import app.tended.care.alarms.AlarmScheduler;
import app.tended.care.update.UpdateManager;
import java.text.DateFormat;
import java.util.Date;
import org.json.JSONObject;

/**
 * "App updates & alarms": the native settings screen for things only the Android app can do —
 * checking alarm reliability settings, ringing a test alarm and installing app updates.
 */
public class AppSettingsActivity extends Activity {
    private static final int INK = 0xFF0F2A33;
    private static final int MUTED = 0xFF5A6F78;
    private static final int PRIMARY = 0xFF0B7A6E;
    private static final String DOWNLOAD_PAGE = "https://github.com/homescreative3d-lang/health-companion-android/releases/latest";
    private LinearLayout content;
    /** The person already said yes to the update, on another screen of Tended. */
    static boolean agreed;
    private LinearLayout updates;
    private volatile boolean checking;
    /** Said yes, but Android must first be told that Tended may install updates. */
    private boolean startWhenAllowed;
    /** While the changes on this phone are sent, before an update starts. */
    private long sendUntil;
    private final Handler clock = new Handler(Looper.getMainLooper());
    private String drawn = "";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ScrollView scroll = new ScrollView(this);
        scroll.setFitsSystemWindows(true);
        scroll.setBackgroundColor(0xFFF6F8FB);
        content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(16), 0, dp(16), dp(32));
        scroll.addView(content);
        setContentView(scroll);
        getWindow().setStatusBarColor(0xFFF6F8FB);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M)
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
    }

    @Override
    protected void onResume() {
        super.onResume();
        AppVisibility.resumed();
        render();
        if (agreed) startWhenAllowed = true;
        agreed = false;
        if (startWhenAllowed && UpdateManager.canInstall(this)) startUpdate();
        else if (startWhenAllowed && !askedToAllow) allowInstalls();
        follow();
    }

    @Override
    protected void onPause() {
        super.onPause();
        AppVisibility.paused();
        clock.removeCallbacksAndMessages(null);
    }

    private void render() {
        content.removeAllViews();

        // Same bar as on every other screen: a 44 dp button with the arrow in its middle, then the title.
        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setMinimumHeight(dp(56));
        ImageView back = new ImageView(this);
        back.setImageResource(R.drawable.tended_back);
        back.setScaleType(ImageView.ScaleType.CENTER);
        back.setContentDescription("Back");
        back.setOnClickListener(v -> finish());
        LinearLayout.LayoutParams backSize = new LinearLayout.LayoutParams(dp(44), dp(44));
        backSize.leftMargin = -dp(10);
        backSize.rightMargin = dp(4);
        header.addView(back, backSize);
        header.addView(text("App updates & alarms", 17, INK, true));
        content.addView(header);

        // ---- Alarm reliability ----
        section("Medicine alarms");
        LinearLayout card = card();
        int problems = 0;
        for (Reliability.Check ch : Reliability.checks(this)) {
            if (!ch.ok) problems++;
            card.addView(checkRow(ch));
            // Android 15 and later refuse this at first for apps that don't come from a store.
            if (!ch.ok && ch.key.equals(Reliability.OVER_APPS) && Build.VERSION.SDK_INT >= 35) {
                card.addView(text("If Android refuses: open Tended's app info, tap the three dots at the top, choose "
                    + "\"Allow restricted settings\", then tap Fix again.", 13, MUTED, false));
                card.addView(button("Open app info", false, v -> openAppInfo()));
            }
        }
        TextView summary = text(problems == 0
            ? "✓ This phone is set up so alarms ring on time and open on the screen, even when it is off, locked or showing another app."
            : "Fix the items above so medicine alarms always ring and open on the screen.", 14, problems == 0 ? PRIMARY : 0xFF8A5A0B, false);
        summary.setPadding(0, dp(8), 0, 0);
        card.addView(summary);

        JSONObject next = AlarmScheduler.next(this);
        TextView nextText = text(next == null
            ? "No alarms scheduled right now."
            : "Next alarm: " + DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(new Date(next.optLong("at")))
                + "\n" + next.optString("title").replace("⏰ ", ""), 14, MUTED, false);
        nextText.setPadding(0, dp(12), 0, dp(8));
        card.addView(nextText);
        card.addView(button("Ring a test alarm", false, v -> {
            AlarmScheduler.scheduleTest(this);
            ((Button) v).setText("Test alarm rings in 5 seconds…");
        }));
        String samsung = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.toLowerCase();
        if (samsung.contains("samsung") || samsung.contains("xiaomi") || samsung.contains("oppo") || samsung.contains("vivo")
            || samsung.contains("oneplus") || samsung.contains("realme") || samsung.contains("huawei")) {
            TextView oem = text("Tip: on " + Build.MANUFACTURER + " phones also set Tended's battery usage to \"Unrestricted\" "
                + "and keep it out of \"Sleeping apps\".", 13, MUTED, false);
            oem.setPadding(0, dp(10), 0, 0);
            card.addView(oem);
            card.addView(button("Open app battery settings", false, v -> openAppInfo()));
        }
        // These makers have switches of their own, which Android can't report.
        if (samsung.contains("xiaomi") || samsung.contains("oppo") || samsung.contains("vivo") || samsung.contains("realme")) {
            TextView pop = text("On " + Build.MANUFACTURER + " phones also open Tended's permissions and allow it to show on the lock screen "
                + "and to open pop-up windows from the background. Otherwise the alarm rings but its screen may not open.", 13, MUTED, false);
            pop.setPadding(0, dp(10), 0, 0);
            card.addView(pop);
            card.addView(button("Open app permissions", false, v -> {
                if (samsung.contains("xiaomi")) open(new Intent("miui.intent.action.APP_PERM_EDITOR").putExtra("extra_pkgname", getPackageName()));
                else openAppInfo();
            }));
        }
        content.addView(card);

        // ---- Updates ----
        section("App updates");
        updates = card();
        content.addView(updates);
        drawn = "";
        renderUpdates();
    }

    /** Draws the update card again when something changed, such as the download or Android's answer. */
    private void renderUpdates() {
        UpdateManager.Step step = UpdateManager.step(this);
        String status = sendUntil > 0 ? "Sending " + changes() + " to the server first." : UpdateManager.lastStatus(this);
        if (step == UpdateManager.Step.REINSTALL && UpdateManager.waiting(this) > 0)
            status += " First connect to the internet and open Tended: " + changes() + " would be lost.";
        int percent = step == UpdateManager.Step.DOWNLOADING ? UpdateManager.percent(this) : 0;
        String now = step + status + percent + checking + UpdateManager.lastCheck(this);
        if (now.equals(drawn)) return;
        drawn = now;
        LinearLayout up = updates;
        up.removeAllViews();

        up.addView(text("Version " + UpdateManager.installedVersionName(this), 16, INK, true));
        long last = UpdateManager.lastCheck(this);
        up.addView(text(last == 0 ? "Not checked yet" : "Last checked " + DateUtils.getRelativeTimeSpanString(last), 13, MUTED, false));
        if (!status.isEmpty()) {
            boolean problem = step == UpdateManager.Step.FAILED || step == UpdateManager.Step.REINSTALL;
            TextView line = text(status, 15, problem ? 0xFFB4403A : INK, false);
            line.setPadding(0, dp(12), 0, 0);
            up.addView(line);
        }

        switch (step) {
            case AVAILABLE:
                if (sendUntil == 0) up.addView(button("Download and install", true, v -> askToStart()));
                break;
            case DOWNLOADING:
                ProgressBar bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
                bar.setIndeterminate(percent < 0);
                bar.setProgress(percent);
                LinearLayout.LayoutParams wide = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(20));
                wide.topMargin = dp(8);
                up.addView(bar, wide);
                if (percent >= 0) up.addView(text(percent + "%", 13, MUTED, false));
                up.addView(button("Cancel", false, v -> inBackground(() -> UpdateManager.cancel(getApplicationContext()))));
                break;
            case INSTALLING:
                break;
            case CONFIRM:
                up.addView(button("Install now", true, v -> startUpdate()));
                break;
            case FAILED:
                up.addView(button("Try again", true, v -> startUpdate()));
                break;
            case REINSTALL:
                up.addView(button("Open the download page", true, v -> open(new Intent(Intent.ACTION_VIEW, Uri.parse(DOWNLOAD_PAGE)))));
                break;
            default:
                break;
        }
        if (step != UpdateManager.Step.DOWNLOADING && step != UpdateManager.Step.INSTALLING) {
            Button check = button(checking ? "Checking…" : "Check for updates", step == UpdateManager.Step.NONE, v -> checkNow());
            check.setEnabled(!checking);
            up.addView(check);
        }

        LinearLayout autoRow = new LinearLayout(this);
        autoRow.setGravity(Gravity.CENTER_VERTICAL);
        autoRow.setPadding(0, dp(16), 0, 0);
        LinearLayout autoText = new LinearLayout(this);
        autoText.setOrientation(LinearLayout.VERTICAL);
        autoText.addView(text("Update without asking", 15, INK, true));
        autoText.addView(text("Otherwise Tended asks before it downloads a new version", 13, MUTED, false));
        autoRow.addView(autoText, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        Switch auto = new Switch(this);
        auto.setChecked(UpdateManager.withoutAsking(this));
        auto.setContentDescription("Update without asking");
        auto.setOnCheckedChangeListener((b, on) -> UpdateManager.setWithoutAsking(this, on));
        autoRow.addView(auto);
        up.addView(autoRow);
    }

    /** Keeps the card true while the screen is open. */
    private void follow() {
        checkSent();
        inBackground(() -> UpdateManager.resume(getApplicationContext()));
        clock.postDelayed(this::follow, 1000);
    }

    /** Runs update work off the main thread, then shows the result. */
    private void inBackground(Runnable work) {
        new Thread(() -> {
            work.run();
            runOnUiThread(() -> {
                if (!isFinishing()) renderUpdates();
            });
        }, "tended-update-screen").start();
    }

    private void checkNow() {
        if (checking) return;
        checking = true;
        renderUpdates();
        inBackground(() -> {
            UpdateManager.Step found = UpdateManager.check(getApplicationContext());
            checking = false;
            if (found == UpdateManager.Step.AVAILABLE) runOnUiThread(this::askToStart);
        });
    }

    private void askToStart() {
        if (isFinishing()) return;
        UpdateManager.asked(this);
        new AlertDialog.Builder(this)
            .setTitle("Update Tended?")
            .setMessage("Version " + UpdateManager.newVersion(this) + " is available. It downloads in the background, also when you close Tended.")
            .setPositiveButton("Download and install", (d, w) -> startUpdate())
            .setNegativeButton("Later", null)
            .show();
    }

    private void startUpdate() {
        startWhenAllowed = false;
        if (!UpdateManager.canInstall(this)) allowInstalls();
        else if (UpdateManager.waiting(this) > 0) sendFirst();
        else inBackground(() -> UpdateManager.start(getApplicationContext()));
    }

    /** What was recorded here goes to the server before the app is replaced. */
    private void sendFirst() {
        if (TendedNativePlugin.syncNow()) {
            sendUntil = System.currentTimeMillis() + 20_000;
            renderUpdates();
        } else notSent();
    }

    /** Called every second while the screen is open. */
    private void checkSent() {
        if (sendUntil == 0) return;
        boolean sent = UpdateManager.waiting(this) == 0;
        if (!sent && System.currentTimeMillis() < sendUntil) return;
        sendUntil = 0;
        if (sent) startUpdate();
        else notSent();
    }

    private void notSent() {
        if (isFinishing()) return;
        new AlertDialog.Builder(this)
            .setTitle(changes() + " not sent yet")
            .setMessage("Tended couldn't reach the server. What you recorded stays on this phone during the update and is sent afterwards.")
            .setPositiveButton("Try again", (d, w) -> sendFirst())
            .setNeutralButton("Update anyway", (d, w) -> inBackground(() -> UpdateManager.start(getApplicationContext())))
            .setNegativeButton("Later", null)
            .show();
    }

    private String changes() {
        int n = UpdateManager.waiting(this);
        return n == 1 ? "1 change" : n + " changes";
    }

    private boolean askedToAllow;

    /** Android's own switch, needed once. The update starts when the person comes back. */
    private void allowInstalls() {
        startWhenAllowed = true;
        askedToAllow = true;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        Toast.makeText(this, "Allow Tended to install updates, then come back", Toast.LENGTH_LONG).show();
        open(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
    }

    private View checkRow(Reliability.Check ch) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, dp(8), 0, dp(8));
        TextView mark = text(ch.ok ? "✓" : "!", 18, ch.ok ? PRIMARY : 0xFFB4403A, true);
        mark.setPadding(0, 0, dp(12), 0);
        row.addView(mark, new LinearLayout.LayoutParams(dp(28), LinearLayout.LayoutParams.WRAP_CONTENT));
        LinearLayout words = new LinearLayout(this);
        words.setOrientation(LinearLayout.VERTICAL);
        words.addView(text(ch.title, 15, INK, true));
        words.addView(text(ch.detail, 13, MUTED, false));
        row.addView(words, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        if (!ch.ok) {
            Button fix = button("Fix", true, v -> open(ch.fix));
            row.addView(fix, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, dp(40)));
        }
        return row;
    }

    private void open(Intent i) {
        try {
            startActivity(i);
        } catch (RuntimeException e) {
            openAppInfo();
        }
    }

    private void openAppInfo() {
        startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
    }

    private void section(String s) {
        TextView t = text(s, 15, INK, true);
        t.setPadding(dp(4), dp(24), 0, dp(8));
        content.addView(t);
    }

    private LinearLayout card() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(dp(16), dp(12), dp(16), dp(16));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFFFFFFFF);
        bg.setCornerRadius(dp(16));
        bg.setStroke(dp(1), 0xFFE1E7EE);
        c.setBackground(bg);
        return c;
    }

    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private Button button(String label, boolean primary, View.OnClickListener onClick) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        b.setTextColor(primary ? 0xFFFFFFFF : 0xFF075E55);
        b.setMinHeight(dp(44));
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(primary ? PRIMARY : 0xFFE0F2EE);
        shape.setCornerRadius(dp(12));
        b.setBackground(shape);
        b.setStateListAnimator(null);
        b.setOnClickListener(onClick);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(10);
        b.setLayoutParams(p);
        b.setPadding(dp(16), 0, dp(16), 0);
        return b;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        render();
    }
}
