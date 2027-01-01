package app.tended.care.alarms;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import app.tended.care.AppVisibility;
import app.tended.care.MainActivity;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/** Full-screen alarm shown over the lock screen and over other apps while a medicine reminder rings. */
public class AlarmActivity extends Activity {
    /** The open alarm screen, if any, so that it follows what happens elsewhere. */
    private static AlarmActivity open;
    /** The screen can open under a finger that is typing in another app, so it ignores the first touches. */
    private static final long SETTLE_MS = 800;
    private List<JSONObject> now = new ArrayList<>();
    private long openedAt;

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
        open = this;
        openedAt = SystemClock.elapsedRealtime();
        load();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        openedAt = SystemClock.elapsedRealtime();
        load();
    }

    @Override
    protected void onDestroy() {
        if (open == this) open = null;
        super.onDestroy();
    }

    /** Shows what still rings, and closes when nothing does. */
    static void refresh() {
        AlarmActivity a = open;
        if (a != null) a.runOnUiThread(a::load);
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

    private void load() {
        now = Ringing.loud(this);
        if (now.isEmpty()) {
            finish();
            return;
        }
        setContentView(build());
        // The sound ends by itself after a while, and then the screen does too.
        getWindow().getDecorView().postDelayed(this::load, AlarmScheduler.RING_TIMEOUT_MS + 1000);
    }

    private View build() {
        boolean due = false;
        boolean test = false;
        for (JSONObject a : now) {
            due |= "due".equals(a.optString("kind", "due"));
            test |= "test".equals(a.optString("kind"));
        }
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

        TextView label = text(test ? "Test alarm" : due ? "Time for a dose" : "Coming up", 15, 0xFF0B7A6E, true);
        label.setPadding(0, dp(28), 0, dp(8));
        root.addView(label);

        // Usually one medicine; several at the same time are listed and answered together.
        LinearLayout list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        for (JSONObject a : now) {
            TextView title = text(a.optString("title", "Medicine reminder").replace("⏰ ", ""), now.size() > 1 ? 22 : 28, 0xFF0F2A33, true);
            title.setPadding(0, dp(now.size() > 1 ? 14 : 0), 0, 0);
            list.addView(title);
            TextView body = text(a.optString("body", ""), 17, 0xFF5A6F78, false);
            body.setPadding(0, dp(4), 0, 0);
            list.addView(body);
        }
        ScrollView scroll = new ScrollView(this);
        scroll.addView(list);
        root.addView(scroll, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        if (due) root.addView(button(now.size() > 1 ? "All taken" : "Taken", 0xFF0B7A6E, 0xFFFFFFFF, v -> taken()), buttonParams());
        root.addView(button("Snooze 5 min", 0xFFE0F2EE, 0xFF075E55, v -> {
            DoseActions.snooze(this, now);
            Toast.makeText(this, "Snoozed for 5 minutes", Toast.LENGTH_SHORT).show();
            finish();
        }), buttonParams());
        root.addView(button("Dismiss", 0xFFFFFFFF, 0xFF0F2A33, v -> {
            DoseActions.dismiss(this, now);
            finish();
        }), buttonParams());
        root.addView(button("Open Tended", 0x00000000, 0xFF5A6F78, v -> {
            DoseActions.dismiss(this, now);
            openApp();
        }), buttonParams());
        return root;
    }

    private void taken() {
        Context app = getApplicationContext();
        // The screen closes at once; if a dose can't be recorded, a notification says so.
        DoseActions.markTaken(app, now, (ok, message) -> {
            if (ok) Toast.makeText(app, message, Toast.LENGTH_LONG).show();
            else AlarmActionReceiver.notifyFailure(app, AlarmStore.slotId(message, 1), message);
        });
        finish();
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
        b.setOnClickListener(v -> {
            if (SystemClock.elapsedRealtime() - openedAt >= SETTLE_MS) onClick.onClick(v);
        });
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
