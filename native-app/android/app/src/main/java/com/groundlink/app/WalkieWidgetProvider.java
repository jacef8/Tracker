package com.groundlink.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

/**
 * GroundLink Walkie-Talkie home-screen widget. Renders from SharedPreferences
 * written by the web app; taps launch MainActivity with a pending action.
 */
public class WalkieWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int id : appWidgetIds) updateOne(context, appWidgetManager, id);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager appWidgetManager,
                                          int appWidgetId, Bundle newOptions) {
        updateOne(context, appWidgetManager, appWidgetId);
    }

    static void refreshAll(Context context) {
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            ComponentName cn = new ComponentName(context, WalkieWidgetProvider.class);
            int[] ids = mgr.getAppWidgetIds(cn);
            if (ids == null) return;
            for (int id : ids) updateOne(context, mgr, id);
        } catch (Exception e) {}
    }

    static void updateOne(Context context, AppWidgetManager mgr, int appWidgetId) {
        try {
            Bundle opts = mgr.getAppWidgetOptions(appWidgetId);
            int minH = opts != null ? opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110) : 110;
            int minW = opts != null ? opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250) : 250;
            boolean compact = WalkieWidgetCopy.compact(minH);
            boolean narrow = WalkieWidgetCopy.narrow(minW);

            String crewKey = WalkieWidgetStore.crewKey(context);
            String crewName = WalkieWidgetStore.crewName(context);
            String status = WalkieWidgetCopy.statusLabel(
                crewKey,
                WalkieWidgetStore.status(context),
                WalkieWidgetStore.live(context),
                WalkieWidgetStore.talking(context),
                WalkieWidgetStore.missed(context));
            String last = WalkieWidgetStore.lastTalk(context);
            boolean live = WalkieWidgetStore.live(context);
            boolean talking = WalkieWidgetStore.talking(context);

            RemoteViews views = new RemoteViews(context.getPackageName(),
                compact ? R.layout.widget_walkie_compact : R.layout.widget_walkie);

            views.setTextViewText(R.id.widget_crew, WalkieWidgetCopy.crewLabel(crewName));
            views.setTextViewText(R.id.widget_status, status);
            views.setTextViewText(R.id.widget_badge, WalkieWidgetCopy.liveBadge(live, talking));
            views.setInt(R.id.widget_badge, "setBackgroundResource",
                talking ? R.drawable.widget_badge_onair
                    : (live ? R.drawable.widget_badge_live : R.drawable.widget_badge_ready));

            if (!compact) {
                if (last != null && !last.isEmpty()) {
                    views.setViewVisibility(R.id.widget_last, View.VISIBLE);
                    views.setTextViewText(R.id.widget_last, last);
                } else {
                    views.setViewVisibility(R.id.widget_last, View.GONE);
                }
                views.setViewVisibility(R.id.widget_crew_btn, narrow ? View.GONE : View.VISIBLE);
            }

            views.setOnClickPendingIntent(R.id.widget_root, pending(context, "map", crewKey, 10));
            views.setOnClickPendingIntent(R.id.widget_talk, pending(context, "talk", crewKey, 11));
            if (!compact) {
                views.setOnClickPendingIntent(R.id.widget_history, pending(context, "history", crewKey, 12));
                views.setOnClickPendingIntent(R.id.widget_map, pending(context, "map", crewKey, 13));
                views.setOnClickPendingIntent(R.id.widget_crew_btn, pending(context, "crew", crewKey, 14));
            }

            mgr.updateAppWidget(appWidgetId, views);
        } catch (Exception e) {}
    }

    static PendingIntent pending(Context context, String action, String crew, int req) {
        Intent i = WalkieWidgetStore.launchIntent(context, action, crew);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (android.os.Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(context, req, i, flags);
    }
}
