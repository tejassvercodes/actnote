package com.actnote.app;

import android.content.pm.ApplicationInfo;
import android.os.Bundle;
import android.util.Log;
import android.webkit.ConsoleMessage;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle state) {
        registerPlugin(BackupDocument.class);
        registerPlugin(PlanPanel.class);
        super.onCreate(state);
        boolean debug = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(debug);
        if (!debug || getBridge() == null) return;
        // Keep Capacitor's grant flow. Generic bridge logs may include Preferences payloads.
        getBridge().getWebView().setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override public void onPermissionRequest(PermissionRequest request) {
                Log.d("ActNote", "WebView permission request");
                super.onPermissionRequest(request);
            }
            @Override public boolean onConsoleMessage(ConsoleMessage msg) {
                String line = msg.message();
                boolean safe = line.matches("ActNote (voice|plan) [A-Z0-9_]+ HTTP [0-9]+ bytes [0-9]+");
                if (msg.messageLevel() == ConsoleMessage.MessageLevel.WARNING)
                    Log.w("ActNote", safe ? line : "WebView warning");
                if (msg.messageLevel() == ConsoleMessage.MessageLevel.ERROR)
                    Log.e("ActNote", safe ? line : "WebView error");
                return true;
            }
        });
    }
}
