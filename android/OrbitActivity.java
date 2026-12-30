package app.vercel.orbitpmm;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsServiceConnection;
import androidx.browser.customtabs.CustomTabsSession;
import androidx.browser.trusted.TrustedWebActivityIntentBuilder;

// The browser owns all web storage and credential prompts. No native JS bridge.
public final class OrbitActivity extends Activity {
    private static final Uri HOME = Uri.parse("https://orbitpmm.vercel.app/");
    private final Handler main = new Handler(Looper.getMainLooper());
    private boolean bound;
    private boolean launched;

    private final CustomTabsServiceConnection connection = new CustomTabsServiceConnection() {
        @Override public void onCustomTabsServiceConnected(ComponentName name, CustomTabsClient client) {
            if (launched || isFinishing() || isDestroyed()) return;
            try {
                client.warmup(0);
                CustomTabsSession session = client.newSession(null);
                if (session != null) {
                    new TrustedWebActivityIntentBuilder(HOME)
                        .setDefaultColorSchemeParams(new CustomTabColorSchemeParams.Builder()
                            .setToolbarColor(0xff0b0c10).setNavigationBarColor(0xff0b0c10).build())
                        .build(session).launchTrustedWebActivity(OrbitActivity.this);
                    launched = true;
                    finish();
                    return;
                }
            } catch (RuntimeException unavailable) {
                // A provider may accept binding but decline trusted tabs.
            }
            openBrowser();
        }
        @Override public void onServiceDisconnected(ComponentName name) { openBrowser(); }
    };

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        try {
            String provider = CustomTabsClient.getPackageName(this, null);
            if (provider != null) bound = CustomTabsClient.bindCustomTabsService(this, provider, connection);
        } catch (RuntimeException unavailable) {
            bound = false;
        }
        if (bound) main.postDelayed(this::openBrowser, 2500);
        else openBrowser();
    }

    private void openBrowser() {
        if (launched || isFinishing() || isDestroyed()) return;
        launched = true;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, HOME).addCategory(Intent.CATEGORY_BROWSABLE));
            finish();
        } catch (ActivityNotFoundException unavailable) {
            new AlertDialog.Builder(this).setTitle("Open Orbit PMM")
                .setMessage("Enable an Android web browser to open Orbit.")
                .setPositiveButton("Close", (dialog, which) -> finish())
                .setOnCancelListener(dialog -> finish()).show();
        }
    }

    @Override protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        if (bound) unbindService(connection);
        super.onDestroy();
    }
}
