package com.actnote.app;

import android.Manifest;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

// Main-thread only. Application scope keeps lock redaction active after the activity closes.
final class PanelDisplay {
    private static final String CHANNEL = "plan_panel";
    static final String OPEN = "com.actnote.app.OPEN_TODAY";
    static final int ID = 7101;

    private final Context context;
    private final NotificationManager manager;
    private boolean listening;

    PanelDisplay(Context context) {
        this.context = context.getApplicationContext();
        this.manager = this.context.getSystemService(NotificationManager.class);
    }
    private Notification detail;
    private Notification summary;
    private boolean redacted;

    // Some devices allow private notification contents on the lock screen.
    // Also replace the full view with a count when the display turns off.
    private final BroadcastReceiver screen = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (detail == null || !allowed()) return;
            boolean locked = Intent.ACTION_SCREEN_OFF.equals(intent.getAction()) || locked();
            if (locked == redacted) return;
            for (StatusBarNotification current : manager.getActiveNotifications()) {
                if (current.getId() == ID && current.getTag() == null) {
                    post(locked);
                    return;
                }
            }
            // Respect a swipe until the next app resume.
            release();
        }
    };

    boolean allowed() {
        return (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context,
            Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
            && manager.areNotificationsEnabled();
    }

    private boolean locked() {
        return context.getSystemService(KeyguardManager.class).isKeyguardLocked();
    }

    private void post(boolean locked) {
        redacted = locked;
        try {
            manager.notify(ID, locked ? summary : detail);
        } catch (SecurityException ignored) {
            // The permission can be revoked between the check and notify.
        }
    }

    private NotificationCompat.Builder base(PendingIntent tap) {
        return new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.mipmap.ic_launcher_foreground)
            .setContentIntent(tap)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .setShowWhen(false);
    }

    private RemoteViews bubble(String text, int background, boolean day) {
        RemoteViews item = new RemoteViews(context.getPackageName(), R.layout.plan_panel_bubble);
        item.setInt(R.id.panel_bubble, "setBackgroundResource", background);
        item.setTextViewText(R.id.panel_bubble, text);
        if (day) item.setTextColor(R.id.panel_bubble, context.getColor(R.color.panel_day_title));
        if (text.startsWith("+")) item.setTextViewTextSize(R.id.panel_bubble, TypedValue.COMPLEX_UNIT_SP, 10);
        return item;
    }

    private RemoteViews layout(JSONObject data, boolean expanded) {
        RemoteViews view = new RemoteViews(context.getPackageName(), R.layout.plan_panel);
        // Some system shades inflate RemoteViews in night mode even in daylight.
        int mode = context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        boolean day = mode == Configuration.UI_MODE_NIGHT_NO;
        if (day) {
            view.setInt(R.id.panel_surface, "setBackgroundResource", R.drawable.panel_day_glass);
            view.setInt(R.id.panel_sub, "setBackgroundResource", R.drawable.panel_day_count);
            view.setTextColor(R.id.panel_header, context.getColor(R.color.panel_day_title));
            view.setTextColor(R.id.panel_sub, context.getColor(R.color.panel_day_count));
        }
        if (expanded) {
            float density = context.getResources().getDisplayMetrics().density;
            int x = Math.round(12 * density);
            int y = Math.round(8 * density);
            view.setViewPadding(R.id.panel_surface, x, y, x, y);
            view.setViewPadding(R.id.panel_bubbles, 0, Math.round(3 * density), 0, 0);
            view.setTextViewTextSize(R.id.panel_header, TypedValue.COMPLEX_UNIT_SP, 16);
        }
        boolean sealed = data.optBoolean("sealed");
        String header = sealed ? "🔒 Your plan is sealed · open ActNote to see it" : data.optString("header");
        String sub = sealed ? "" : data.optString("sub");
        view.setTextViewText(R.id.panel_header, header);
        view.setInt(R.id.panel_header, "setMaxLines", expanded ? 3 : sealed ? 2 : 1);
        view.setTextViewText(R.id.panel_sub, sub);
        view.setViewVisibility(R.id.panel_sub, sub.isEmpty() ? View.GONE : View.VISIBLE);
        view.removeAllViews(R.id.panel_bubbles);
        view.setViewVisibility(R.id.panel_bubbles, sealed ? View.GONE : View.VISIBLE);
        if (sealed) return view;
        int pending = day ? R.drawable.panel_day_pending : R.drawable.panel_pending;
        int high = day ? R.drawable.panel_day_high : R.drawable.panel_high;
        int outline = day ? R.drawable.panel_day_done : R.drawable.panel_done;
        JSONArray items = data.optJSONArray("bubbles");
        for (int i = 0; items != null && i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null) continue;
            boolean done = item.optBoolean("done");
            int ring = done ? outline : item.optBoolean("high") ? high : pending;
            view.addView(R.id.panel_bubbles, bubble(done ? "" : item.optString("emoji", "•"), ring, day));
        }
        int more = data.optInt("more");
        if (more > 0) view.addView(R.id.panel_bubbles, bubble("+" + more, pending, day));
        return view;
    }


    void hide() {
        release();
        manager.cancel(ID);
    }

    private void release() {
        if (listening) context.unregisterReceiver(screen);
        listening = false;
        detail = summary = null;
    }

    void show(JSONObject data) {
        if (!allowed()) return;
        if (!listening) {
            IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
            filter.addAction(Intent.ACTION_SCREEN_ON);
            filter.addAction(Intent.ACTION_USER_PRESENT);
            ContextCompat.registerReceiver(context, screen, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
            listening = true;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Today's plan", NotificationManager.IMPORTANCE_LOW);
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            manager.createNotificationChannel(channel);
        }
        Intent open = new Intent(context, MainActivity.class).setAction(OPEN)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(context, ID, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        int left = data.optInt("left");
        String count = "ActNote · " + left + (left == 1 ? " task left" : " tasks left");
        summary = base(tap).setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setContentTitle(count).build();
        detail = base(tap)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(summary)
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
            .setCustomContentView(layout(data, false))
            .setCustomBigContentView(layout(data, true))
            .build();
        post(locked());
    }
}
