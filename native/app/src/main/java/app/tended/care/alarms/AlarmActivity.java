package app.tended.care.alarms;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Intent;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import app.tended.care.AppVisibility;
import app.tended.care.MainActivity;
import org.json.JSONObject;

/** Full-screen alarm shown over the lock screen while a medicine reminder rings. */
public class AlarmActivity extends Activity {
    private JSONObject alarm;
    private int alarmId;
    private TextView status;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        load(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        load(intent);
    }

    @Override
    protected void onResume() {
        super.onResume();
        AppVisibility.resumed();
    }

    @Override
    protected void onPause() {
        super.onPause();
        AppVisibility.paused();
    }

    private void load(Intent intent) {
        alarmId = intent.getIntExtra(AlarmScheduler.EXTRA_ID, 0);
        alarm = AlarmStore.get(this, alarmId);
        if (alarm == null) {
            finish();
            return;
        }
        setContentView(build());
    }

    private View build() {
        String kind = alarm.optString("kind", "due");
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setBackgroundColor(0xFFF6F8FB);
        root.setFitsSystemWindows(true);
        int pad = dp(28);
        root.setPadding(pad, dp(64), pad, pad);

        ImageView logo = new ImageView(this);
        logo.setImageResource(getApplicationInfo().icon);
        root.addView(logo, new LinearLayout.LayoutParams(dp(72), dp(72)));

        TextView label = text("test".equals(kind) ? "TEST ALARM" : "before".equals(kind) ? "COMING UP" : "MEDICINE DUE", 13, 0xFF0B7A6E, true);
        label.setLetterSpacing(0.12f);
        label.setPadding(0, dp(28), 0, dp(8));
        root.addView(label);

        TextView title = text(alarm.optString("title", "Medicine reminder").replace("⏰ ", ""), 28, 0xFF0F2A33, true);
        root.addView(title);
        TextView body = text(alarm.optString("body", ""), 17, 0xFF5A6F78, false);
        body.setPadding(0, dp(10), 0, 0);
        root.addView(body);

        View spacer = new View(this);
        root.addView(spacer, new LinearLayout.LayoutParams(1, 0, 1f));

        status = text("", 15, 0xFF2C4650, false);
        status.setPadding(0, 0, 0, dp(12));
        root.addView(status);

        if ("due".equals(kind)) root.addView(button("Taken", 0xFF0B7A6E, 0xFFFFFFFF, v -> taken()), buttonParams());
        if (!"test".equals(kind)) root.addView(button("Snooze 5 min", 0xFFE0F2EE, 0xFF075E55, v -> {
            AlarmScheduler.stopRinging(this, alarmId);
            DoseActions.snooze(this, alarm);
            Toast.makeText(this, "Snoozed for 5 minutes", Toast.LENGTH_SHORT).show();
            finish();
        }), buttonParams());
        root.addView(button("Open Tended", 0xFFFFFFFF, 0xFF0F2A33, v -> {
            AlarmScheduler.stopRinging(this, alarmId);
            openApp();
        }), buttonParams());
        root.addView(button("Dismiss", 0x00000000, 0xFF5A6F78, v -> {
            AlarmScheduler.stopRinging(this, alarmId);
            finish();
        }), buttonParams());
        return root;
    }

    private void taken() {
        AlarmScheduler.stopRinging(this, alarmId);
        status.setText("Recording…");
        DoseActions.markTaken(this, alarm.optString("doseId"), (ok, message) -> {
            if (isFinishing()) return;
            if (ok) {
                Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
                finish();
            } else {
                status.setText(message);
            }
        });
    }

    private void openApp() {
        KeyguardManager km = (KeyguardManager) getSystemService(KEYGUARD_SERVICE);
        Runnable go = () -> {
            startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            finish();
        };
        if (km != null && km.isKeyguardLocked() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            km.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
                @Override
                public void onDismissSucceeded() { go.run(); }
            });
        } else {
            go.run();
        }
    }

    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private Button button(String label, int bg, int fg, View.OnClickListener onClick) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        b.setTextColor(fg);
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(bg);
        shape.setCornerRadius(dp(16));
        if (bg == 0xFFFFFFFF) shape.setStroke(dp(1), 0xFFC9D3DD);
        b.setBackground(shape);
        b.setStateListAnimator(null);
        b.setOnClickListener(onClick);
        return b;
    }

    private LinearLayout.LayoutParams buttonParams() {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(56));
        p.topMargin = dp(10);
        return p;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
