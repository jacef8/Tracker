package com.groundlink.app;

import android.content.Context;
import android.webkit.JavascriptInterface;

/**
 * window.GLWidget: the page writes walkie-talkie state for the home-screen
 * widget, and reads the pending tap action after a widget launch.
 */
public class WalkieWidgetBridge {
    private final Context ctx;

    WalkieWidgetBridge(Context c) { ctx = c.getApplicationContext(); }

    @JavascriptInterface
    public void setState(String json) {
        try {
            WalkieWidgetStore.saveState(ctx, json);
            WalkieWidgetProvider.refreshAll(ctx);
        } catch (Exception e) {}
    }

    @JavascriptInterface
    public String peekAction() {
        try { return WalkieWidgetStore.peekActionJson(ctx); } catch (Exception e) { return ""; }
    }

    @JavascriptInterface
    public String takeAction() {
        try {
            String json = WalkieWidgetStore.peekActionJson(ctx);
            WalkieWidgetStore.clearPending(ctx);
            return json;
        } catch (Exception e) { return ""; }
    }

    @JavascriptInterface
    public void clearAction() {
        try { WalkieWidgetStore.clearPending(ctx); } catch (Exception e) {}
    }

    @JavascriptInterface
    public int version() { return 1; }
}
