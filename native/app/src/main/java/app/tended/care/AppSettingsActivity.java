package app.tended.care;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.format.DateUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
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
    private LinearLayout content;
    private TextView updateStatus;
    private Button checkButton;
    private boolean checking;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ScrollView scroll = new ScrollView(this);
        scroll.setFitsSystemWindows(true);
        scroll.setBackgroundColor(0xFFF6F8FB);
        content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(20), dp(16), dp(20), dp(32));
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
    }

    @Override
    protected void onPause() {
        super.onPause();
        AppVisibility.paused();
    }

    private void render() {
        content.removeAllViews();

        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        TextView back = text("←", 24, INK, false);
        back.setPadding(0, 0, dp(16), 0);
        back.setContentDescription("Back");
        back.setOnClickListener(v -> finish());
        header.addView(back);
        ImageView logo = new ImageView(this);
        logo.setImageResource(getApplicationInfo().icon);
        header.addView(logo, new LinearLayout.LayoutParams(dp(40), dp(40)));
        TextView title = text("App updates & alarms", 22, INK, true);
        title.setPadding(dp(12), 0, 0, 0);
        header.addView(title);
        content.addView(header);

        // ---- Alarm reliability ----
        section("Medicine alarms");
        LinearLayout card = card();
        int problems = 0;
        for (Reliability.Check ch : Reliability.checks(this)) {
            if (!ch.ok) problems++;
            card.addView(checkRow(ch));
        }
        TextView summary = text(problems == 0
            ? "✓ This phone is set up so alarms ring on time, even when Tended is closed or the phone is locked."
            : "Fix the items above so medicine alarms always ring.", 14, problems == 0 ? PRIMARY : 0xFF8A5A0B, false);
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
            card.addView(button("Open app battery settings", false,
                v -> open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())))));
        }
        content.addView(card);

        // ---- Updates ----
        section("App updates");
        LinearLayout up = card();
        up.addView(text("Version " + UpdateManager.installedVersionName(this), 16, INK, true));
        long last = UpdateManager.lastCheck(this);
        up.addView(text(last == 0 ? "Not checked yet" : "Last checked " + DateUtils.getRelativeTimeSpanString(last), 13, MUTED, false));

        LinearLayout autoRow = new LinearLayout(this);
        autoRow.setGravity(Gravity.CENTER_VERTICAL);
        autoRow.setPadding(0, dp(12), 0, dp(4));
        LinearLayout autoText = new LinearLayout(this);
        autoText.setOrientation(LinearLayout.VERTICAL);
        autoText.addView(text("Update automatically", 15, INK, true));
        autoText.addView(text("Checks every 6 hours and installs new versions", 13, MUTED, false));
        autoRow.addView(autoText, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        Switch auto = new Switch(this);
        auto.setChecked(UpdateManager.autoUpdate(this));
        auto.setContentDescription("Update automatically");
        auto.setOnCheckedChangeListener((b, on) -> UpdateManager.setAutoUpdate(this, on));
        autoRow.addView(auto);
        up.addView(autoRow);

        updateStatus = text(UpdateManager.lastStatus(this), 14, MUTED, false);
        updateStatus.setPadding(0, dp(8), 0, 0);
        up.addView(updateStatus);
        if (!UpdateManager.canInstall(this) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            up.addView(text("To install updates, allow Tended to \"Install unknown apps\" (one time).", 13, 0xFF8A5A0B, false));
            up.addView(button("Allow installing updates", false, v -> open(
                new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())))));
        }
        checkButton = button(checking ? "Checking…" : "Check for updates", true, v -> checkNow());
        checkButton.setEnabled(!checking);
        up.addView(checkButton);
        content.addView(up);
    }

    private void checkNow() {
        if (checking) return;
        checking = true;
        checkButton.setEnabled(false);
        checkButton.setText("Checking…");
        new Thread(() -> {
            UpdateManager.Result r = UpdateManager.checkAndInstall(getApplicationContext(), true,
                msg -> runOnUiThread(() -> { if (updateStatus != null) updateStatus.setText(msg); }));
            runOnUiThread(() -> {
                checking = false;
                if (!isFinishing()) render();
                if (r == UpdateManager.Result.NEEDS_INSTALL_PERMISSION && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
                    open(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
            });
        }, "tended-update-check").start();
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
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
        }
    }

    private void section(String s) {
        TextView t = text(s.toUpperCase(), 12, MUTED, true);
        t.setLetterSpacing(0.08f);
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
