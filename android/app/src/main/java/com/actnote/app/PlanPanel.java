package com.actnote.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "PlanPanel")
public class PlanPanel extends Plugin {
    private static PanelDisplay panel;

    private static PanelDisplay display(Context context) {
        if (panel == null) panel = new PanelDisplay(context);
        return panel;
    }

    @Override protected void handleOnNewIntent(Intent intent) {
        // BridgeActivity forwards both cold starts and subsequent singleTask taps.
        if (intent != null && PanelDisplay.OPEN.equals(intent.getAction())) {
            intent.setAction(null);
            notifyListeners("openToday", new JSObject(), true);
        }
    }

    @PluginMethod public void show(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            display(getContext()).show(call.getData());
            call.resolve();
        });
    }

    @PluginMethod public void hide(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            display(getContext()).hide();
            call.resolve();
        });
    }

    @PluginMethod public void stageNext(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSONObject data = call.getData();
            schedule(getContext(), data.optLong("at"), data.optLong("until"), data.optJSONObject("payload"));
            call.resolve();
        });
    }

    // One private, inexact alarm. No service, exact-alarm permission or task database.
    private static void schedule(Context context, long at, long until, JSONObject payload) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        Intent intent = new Intent(context, Rollover.class);
        PendingIntent previous = PendingIntent.getBroadcast(context, PanelDisplay.ID, intent,
            PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
        if (previous != null) {
            alarms.cancel(previous);
            previous.cancel();
        }
        if (at <= System.currentTimeMillis() || !display(context).allowed()) return;
        if (payload != null) intent.putExtra("panel", payload.toString());
        intent.putExtra("until", until);
        PendingIntent pending = PendingIntent.getBroadcast(context, PanelDisplay.ID, intent, PendingIntent.FLAG_IMMUTABLE);
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
    }

    public static class Rollover extends BroadcastReceiver {
        @Override public void onReceive(Context context, Intent intent) {
            long until = intent.getLongExtra("until", 0);
            String value = intent.getStringExtra("panel");
            if (value != null && System.currentTimeMillis() < until) {
                try {
                    display(context).show(new JSONObject(value));
                    schedule(context, until, 0, null);
                    return;
                } catch (JSONException ignored) {
                    // Never log notification contents or keep yesterday's plan on failure.
                }
            }
            display(context).hide();
        }
    }
}
