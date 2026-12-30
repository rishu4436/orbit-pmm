package app.vercel.orbitpmm;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.widget.*;
import android.graphics.Color;
import com.getcapacitor.BridgeActivity;
import androidx.core.view.WindowCompat;

public class MainActivity extends BridgeActivity {
    private final Handler timer = new Handler(Looper.getMainLooper());
    private View cover;
    @Override protected void onCreate(Bundle state) {
        registerPlugin(OrbitDevice.class);
        super.onCreate(state);
        if (bridge == null) return;
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightStatusBars(false);
        bridge.getWebView().getSettings().setAllowFileAccess(false);
        bridge.getWebView().getSettings().setAllowContentAccess(false);
        bridge.getWebView().setBackgroundColor(Color.rgb(11,12,16));
        timer.postDelayed(this::showRecovery, 12000);
    }
    void ready() {
        timer.removeCallbacksAndMessages(null);
        if (cover != null) cover.setVisibility(View.GONE);
    }
    private void showRecovery() {
        if (isFinishing() || isDestroyed()) return;
        LinearLayout panel = new LinearLayout(this);
        panel.setBackgroundColor(Color.rgb(11,12,16));
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        ImageView icon = new ImageView(this);
        icon.setImageResource(R.drawable.planet);
        panel.addView(icon);
        TextView text = new TextView(this);
        text.setText("Orbit couldn't start.\nUpdate Android System WebView and try again.");
        text.setGravity(Gravity.CENTER);
        text.setTextColor(Color.WHITE);
        text.setTextSize(17);
        text.setPadding(40,32,40,48);
        panel.addView(text);
        Button retry = new Button(this);
        retry.setText("Reload Orbit");
        retry.setOnClickListener(v -> recreate());
        panel.addView(retry);
        cover = panel;
        addContentView(panel,new FrameLayout.LayoutParams(-1,-1));
    }
    @Override public void onDestroy() { ready(); super.onDestroy(); }
}
