package com.groundlink.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;

/**
 * SharedPreferences backing the walkie-talkie home-screen widget.
 *
 * The web app writes crew / live / status through window.GLWidget.setState.
 * Widget taps write a pending action that MainActivity and the page consume
 * on cold start and resume. No timers, no background polling.
 */
final class WalkieWidgetStore {
    static final String PREFS = "gl_widget";
    static final String EXTRA_ACTION = "gl_widget_action";
    static final String EXTRA_CREW = "gl_widget_crew";
    static final String ACTION_WIDGET = "com.groundlink.app.WIDGET";

    static final String KEY_CREW = "crewKey";
    static final String KEY_NAME = "crewName";
    static final String KEY_STATUS = "status";
    static final String KEY_LAST = "lastTalk";
    static final String KEY_LIVE = "live";
    static final String KEY_TALKING = "talking";
    static final String KEY_MISSED = "missed";
    static final String KEY_PENDING_ACTION = "pendingAction";
    static final String KEY_PENDING_CREW = "pendingCrew";
    static final String KEY_SIG = "sig";

    private WalkieWidgetStore() {}

    static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void saveState(Context ctx, String json) {
        if (ctx == null || json == null || json.length() > 8000) return;
        String crewKey = jsonString(json, KEY_CREW);
        String crewName = jsonString(json, KEY_NAME);
        String status = jsonString(json, KEY_STATUS);
        String lastTalk = jsonString(json, KEY_LAST);
        boolean live = jsonBool(json, KEY_LIVE);
        boolean talking = jsonBool(json, KEY_TALKING);
        int missed = jsonInt(json, KEY_MISSED);
        String sig = crewKey + "|" + crewName + "|" + status + "|" + lastTalk + "|" + live + "|" + talking + "|" + missed;
        SharedPreferences p = prefs(ctx);
        if (sig.equals(p.getString(KEY_SIG, ""))) return;
        p.edit()
            .putString(KEY_CREW, crewKey)
            .putString(KEY_NAME, crewName)
            .putString(KEY_STATUS, status)
            .putString(KEY_LAST, lastTalk)
            .putBoolean(KEY_LIVE, live)
            .putBoolean(KEY_TALKING, talking)
            .putInt(KEY_MISSED, missed)
            .putString(KEY_SIG, sig)
            .apply();
    }

    static String crewKey(Context ctx) { return prefs(ctx).getString(KEY_CREW, ""); }
    static String crewName(Context ctx) { return prefs(ctx).getString(KEY_NAME, ""); }
    static String status(Context ctx) { return prefs(ctx).getString(KEY_STATUS, ""); }
    static String lastTalk(Context ctx) { return prefs(ctx).getString(KEY_LAST, ""); }
    static boolean live(Context ctx) { return prefs(ctx).getBoolean(KEY_LIVE, false); }
    static boolean talking(Context ctx) { return prefs(ctx).getBoolean(KEY_TALKING, false); }
    static int missed(Context ctx) { return prefs(ctx).getInt(KEY_MISSED, 0); }

    static void setPending(Context ctx, String action, String crew) {
        if (ctx == null || !WalkieWidgetCopy.validAction(action)) return;
        prefs(ctx).edit()
            .putString(KEY_PENDING_ACTION, action)
            .putString(KEY_PENDING_CREW, crew == null ? "" : crew)
            .apply();
    }

    static String peekActionJson(Context ctx) {
        SharedPreferences p = prefs(ctx);
        String action = p.getString(KEY_PENDING_ACTION, "");
        if (!WalkieWidgetCopy.validAction(action)) return "";
        String crew = p.getString(KEY_PENDING_CREW, "");
        return "{\"action\":\"" + escape(action) + "\",\"crew\":\"" + escape(crew) + "\"}";
    }

    static void clearPending(Context ctx) {
        prefs(ctx).edit().remove(KEY_PENDING_ACTION).remove(KEY_PENDING_CREW).apply();
    }

    static boolean captureIntent(Context ctx, Intent intent) {
        if (ctx == null || intent == null) return false;
        String action = intent.getStringExtra(EXTRA_ACTION);
        String crew = intent.getStringExtra(EXTRA_CREW);
        if (!WalkieWidgetCopy.validAction(action)) {
            Uri data = intent.getData();
            if (data != null && "groundlink".equals(data.getScheme()) && "widget".equals(data.getHost())) {
                String path = data.getPath();
                if (path != null && path.startsWith("/")) path = path.substring(1);
                action = path;
                if (crew == null || crew.isEmpty()) crew = data.getQueryParameter("crew");
            }
        }
        if (!WalkieWidgetCopy.validAction(action)) return false;
        if (crew == null || crew.isEmpty()) crew = crewKey(ctx);
        setPending(ctx, action, crew);
        intent.removeExtra(EXTRA_ACTION);
        intent.removeExtra(EXTRA_CREW);
        return true;
    }

    static Intent launchIntent(Context ctx, String action, String crew) {
        Intent i = new Intent(ctx, MainActivity.class);
        i.setAction(ACTION_WIDGET);
        i.putExtra(EXTRA_ACTION, action);
        i.putExtra(EXTRA_CREW, crew == null ? "" : crew);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
            | Intent.FLAG_ACTIVITY_CLEAR_TOP
            | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return i;
    }

    static String jsonString(String json, String key) {
        if (json == null || key == null) return "";
        String needle = "\"" + key + "\"";
        int i = json.indexOf(needle);
        if (i < 0) return "";
        int colon = json.indexOf(':', i + needle.length());
        if (colon < 0) return "";
        int q1 = json.indexOf('"', colon + 1);
        if (q1 < 0) return "";
        StringBuilder sb = new StringBuilder();
        for (int p = q1 + 1; p < json.length(); p++) {
            char c = json.charAt(p);
            if (c == '\\' && p + 1 < json.length()) {
                sb.append(json.charAt(p + 1));
                p++;
                continue;
            }
            if (c == '"') break;
            sb.append(c);
        }
        return sb.toString();
    }

    static boolean jsonBool(String json, String key) {
        String raw = jsonRaw(json, key);
        return "true".equals(raw);
    }

    static int jsonInt(String json, String key) {
        String raw = jsonRaw(json, key);
        try { return Integer.parseInt(raw); } catch (Exception e) { return 0; }
    }

    static String jsonRaw(String json, String key) {
        if (json == null || key == null) return "";
        String needle = "\"" + key + "\"";
        int i = json.indexOf(needle);
        if (i < 0) return "";
        int colon = json.indexOf(':', i + needle.length());
        if (colon < 0) return "";
        int p = colon + 1;
        while (p < json.length() && Character.isWhitespace(json.charAt(p))) p++;
        int end = p;
        while (end < json.length()) {
            char c = json.charAt(end);
            if (c == ',' || c == '}' || Character.isWhitespace(c)) break;
            end++;
        }
        return json.substring(p, end).replace("\"", "");
    }

    static String escape(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\").replace("\"", "\\\"");
    }
}
