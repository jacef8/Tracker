package com.groundlink.app;

import android.Manifest;
import android.app.ActivityManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "GLMainActivity";

    private AudioRouter audioRouter;
    private SensorBridge sensorBridge;

    // ── Car-radio fix ──────────────────────────────────────────────────────
    // WebView voice (LiveKit/WebRTC) makes Chromium flip Android into
    // MODE_IN_COMMUNICATION, which opens a Bluetooth HFP/SCO link — a car reads
    // that as an incoming PHONE CALL and mutes the FM/media. While voice is active
    // we hold MODE_NORMAL and tear down SCO, so receive audio plays over A2DP media
    // and the radio keeps playing. The web app drives this via window.GLAudioRouter
    // (voice.js calls startMediaMode() on connect, stopMediaMode() on leave). We
    // re-assert whenever something flips the mode back.
    static class AudioRouter {
        private final Context ctx;
        private final AudioManager am;
        private final Handler handler = new Handler(Looper.getMainLooper());
        private boolean active = false;
        private Object modeListener; // AudioManager.OnModeChangedListener (API 31+)
        // Only re-logged when the external/internal classification actually CHANGES (or on the
        // first applyOnce() of a session) — the poll runs every 1.5s the whole time voice is
        // connected, and logging every tick would burn through the rotating slot log in seconds.
        private Boolean lastLoggedExternal = null;
        private String lastExternalType = null; // set as a side effect of hasExternalAudioOut()
        private final Runnable poll = new Runnable() {
            @Override public void run() {
                if (!active) return;
                applyOnce();
                handler.postDelayed(this, 1500);
            }
        };

        AudioRouter(Context c) {
            ctx = c.getApplicationContext();
            am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        }

        // Tied to "any voice room connected" (see voice.js _syncVoiceService), not to active
        // speech like startMediaMode/stopMediaMode above — the goal here is reliable background
        // RECEPTION for the whole session, not just audio-routing correctness during a burst.
        @JavascriptInterface
        public void startVoiceService() {
            try { VoiceForegroundService.start(ctx); } catch (Exception e) {}
        }

        @JavascriptInterface
        public void stopVoiceService() {
            try { VoiceForegroundService.stop(ctx); } catch (Exception e) {}
        }

        // User setting (Settings → "Voice notification icon"). The foreground service itself
        // can't be hidden entirely — that's the whole OS-level trade-off for staying alive
        // unthrottled in the background — but its notification's IMPORTANCE can be lowered to
        // MIN, which removes the status-bar icon specifically while the service keeps running.
        // Stored so VoiceForegroundService can read it independently of any particular JS call.
        @JavascriptInterface
        public void setVoiceNotificationVisible(boolean visible) {
            try { VoiceForegroundService.setIconVisible(ctx, visible); } catch (Exception e) {}
        }

        @JavascriptInterface
        public void startMediaMode() {
            if (am == null) return;
            logAudio("start-media-mode sdk=" + Build.VERSION.SDK_INT);
            handler.post(new Runnable() { @Override public void run() {
                active = true;
                lastLoggedExternal = null;   // force a fresh log line for this session
                applyOnce();
                // Re-assert continuously — WebRTC/Chromium keep flipping the audio mode, so a light
                // 1.5s poll (plus the mode-change listener on API 31+) keeps our routing pinned.
                handler.removeCallbacks(poll);
                handler.postDelayed(poll, 1500);
                if (Build.VERSION.SDK_INT >= 31 && modeListener == null) {
                    AudioManager.OnModeChangedListener l = new AudioManager.OnModeChangedListener() {
                        @Override public void onModeChanged(int mode) { if (active) applyOnce(); }
                    };
                    modeListener = l;
                    try { am.addOnModeChangedListener(ctx.getMainExecutor(), l); } catch (Exception e) {}
                }
            }});
        }

        @JavascriptInterface
        public void stopMediaMode() {
            if (am == null) return;
            logAudio("stop-media-mode");
            handler.post(new Runnable() { @Override public void run() {
                active = false;
                handler.removeCallbacks(poll);
                if (modeListener != null && Build.VERSION.SDK_INT >= 31) {
                    try { am.removeOnModeChangedListener((AudioManager.OnModeChangedListener) modeListener); } catch (Exception e) {}
                    modeListener = null;
                }
                // Voice is done → hand the phone back to normal audio.
                try {
                    if (Build.VERSION.SDK_INT >= 31) { try { am.clearCommunicationDevice(); } catch (Exception e) {} }
                    else { if (am.isSpeakerphoneOn()) am.setSpeakerphoneOn(false); }
                    if (am.getMode() != AudioManager.MODE_NORMAL) am.setMode(AudioManager.MODE_NORMAL);
                } catch (Exception e) {}
            }});
        }

        private void applyOnce() {
            try {
                boolean external = hasExternalAudioOut();
                boolean justChanged = (lastLoggedExternal == null || lastLoggedExternal != external);
                lastLoggedExternal = external;
                if (justChanged) {
                    logAudio("applyOnce external=" + external
                        + (external ? " type=" + lastExternalType : "")
                        + " modeBefore=" + am.getMode());
                }
                if (external) {
                    // A car/Bluetooth or wired output is connected: hold MODE_NORMAL and tear down
                    // SCO so a vehicle plays voice as A2DP media and the FM/radio isn't muted.
                    // Every call here is guarded (only touch the system API if something is
                    // actually different from what we want) EXCEPT this one used to be
                    // unconditional -- calling clearCommunicationDevice() every single 1.5s
                    // cycle even when there was nothing to clear, which briefly interrupts the
                    // active audio route each time. That's the likely cause of periodic music
                    // "ducking" reported on Android Auto: this poll runs continuously the whole
                    // time voice/auto-listen is connected in a car, which is most of a drive.
                    if (am.getMode() != AudioManager.MODE_NORMAL) am.setMode(AudioManager.MODE_NORMAL);
                    if (Build.VERSION.SDK_INT >= 31) {
                        try { if (am.getCommunicationDevice() != null) am.clearCommunicationDevice(); } catch (Exception e) {}
                    } else {
                        if (am.isBluetoothScoOn()) {
                            am.setBluetoothScoOn(false);
                            try { am.stopBluetoothSco(); } catch (Exception e) {}
                        }
                    }
                } else {
                    // No external audio device → force COMMUNICATION mode + the built-in LOUDSPEAKER.
                    // WebRTC otherwise flip-flops between a media stream (speaker) and a voice stream
                    // (earpiece); pinning MODE_IN_COMMUNICATION + speakerphone keeps the walkie-talkie
                    // consistently loud on the phone's own speaker.
                    if (am.getMode() != AudioManager.MODE_IN_COMMUNICATION) am.setMode(AudioManager.MODE_IN_COMMUNICATION);
                    String setResult = "n/a(pre-31)";
                    if (Build.VERSION.SDK_INT >= 31) {
                        try {
                            AudioDeviceInfo spk = findOutput(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER);
                            AudioDeviceInfo cur = am.getCommunicationDevice();
                            if (spk == null) {
                                setResult = "no-speaker-device-found";
                            } else if (cur == null || cur.getType() != AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
                                boolean ok = am.setCommunicationDevice(spk);
                                AudioDeviceInfo after = am.getCommunicationDevice();
                                setResult = "setCommunicationDevice(ok=" + ok + ") after=" + (after != null ? after.getType() : "null");
                            } else {
                                setResult = "already-speaker";
                            }
                        } catch (Exception e) { setResult = "threw:" + e.getMessage(); }
                    }
                    try { if (!am.isSpeakerphoneOn()) am.setSpeakerphoneOn(true); } catch (Exception e) {}
                    if (justChanged) {
                        // Fires once per session, right after the attempt, with the ACTUAL result —
                        // this is the line that answers "did forcing the speaker really take
                        // effect" instead of assuming it did.
                        logAudio("applyOnce result=" + setResult + " speakerphoneOnAfter=" + am.isSpeakerphoneOn());
                    }
                }
            } catch (Exception e) {}
        }

        // Is a real MEDIA audio device (car stereo / earbuds / wired / USB / Android Auto)
        // connected? Originally an ALLOWLIST of specific types (Bluetooth A2DP, wired headset,
        // etc) — but a truck's Android Auto can connect via other types too (USB accessory mode,
        // dock, automotive bus, BLE audio), and missing even one meant the app wrongly concluded
        // "no car connected" and forced communication/call mode — reported as "Android Auto still
        // thinks it's a phone call." Flipped to a DENYLIST instead: anything that ISN'T the
        // phone's own built-in speaker/earpiece (or the watch's Bluetooth SCO link, or an internal
        // virtual device) counts as external, so no future car connection type can slip through.
        private boolean hasExternalAudioOut() {
            lastExternalType = null;
            try {
                for (AudioDeviceInfo d : am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
                    switch (d.getType()) {
                        case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER:
                        case AudioDeviceInfo.TYPE_BUILTIN_EARPIECE:
                        case AudioDeviceInfo.TYPE_BLUETOOTH_SCO:   // a paired smartwatch — user wants the phone speaker, not diverted
                        case AudioDeviceInfo.TYPE_TELEPHONY:
                        case AudioDeviceInfo.TYPE_REMOTE_SUBMIX:   // internal (screen recording etc), not a real output
                            continue;
                    }
                    lastExternalType = String.valueOf(d.getType());   // which type actually tripped this — diagnostic only
                    return true;   // anything else — A2DP, wired, USB, dock, automotive bus, BLE audio, Android Auto — is external
                }
            } catch (Exception e) {}
            return false;
        }

        // Rotating 40-slot debug log at gl/_debug/phoneAudioLog/<slot> — mirrors the watch's own
        // voiceLog pattern (gl rules are wide open, no auth needed). Lets audio-routing decisions
        // be pulled and read after the fact instead of needing a live logcat session, which is
        // exactly what made diagnosing the watch's cellular-vs-Bluetooth confusion tractable.
        private void logAudio(String event) {
            new Thread(() -> {
                try {
                    SharedPreferences p = ctx.getSharedPreferences("groundlink_audio_dbg", Context.MODE_PRIVATE);
                    int n = p.getInt("slotCounter", 0);
                    p.edit().putInt("slotCounter", n + 1).apply();
                    int slot = n % 40;
                    String json = "{\"ts\":" + System.currentTimeMillis() + ",\"event\":\""
                        + event.replace("\\", "\\\\").replace("\"", "\\\"") + "\"}";
                    HttpURLConnection c = (HttpURLConnection) new URL(
                        "https://tracker-58b87-default-rtdb.firebaseio.com/gl/_debug/phoneAudioLog/" + slot + ".json"
                    ).openConnection();
                    c.setRequestMethod("PUT");
                    c.setDoOutput(true);
                    c.setConnectTimeout(8000);
                    c.setReadTimeout(8000);
                    c.setRequestProperty("Content-Type", "application/json");
                    try (java.io.OutputStream os = c.getOutputStream()) {
                        os.write(json.getBytes(StandardCharsets.UTF_8));
                    }
                    c.getInputStream().close();
                    c.disconnect();
                } catch (Exception e) { /* best-effort diagnostic only */ }
            }).start();
        }

        private AudioDeviceInfo findOutput(int type) {
            try {
                for (AudioDeviceInfo d : am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
                    if (d.getType() == type) return d;
                }
            } catch (Exception e) {}
            return null;
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Never let the Android WebView serve a stale copy of the app page from its own
        // HTTP cache. Freshness/offline are handled by the service worker (network-first
        // with a timeout fallback), so the WebView itself should always go to the network.
        try {
            WebSettings settings = this.getBridge().getWebView().getSettings();
            settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        } catch (Exception e) {
            // If anything is unavailable, fall back to default behavior.
        }
        checkLiveWebBuild();
        // Push-to-talk voice uses the WebView's getUserMedia, which needs the RECORD_AUDIO
        // *runtime* permission — declaring it in the manifest is not enough on Android 6+.
        // Nothing was requesting it, so the mic was silently blocked with no system prompt.
        // Ask for it up front; Android only shows the dialog if it isn't already granted.
        try {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(this, new String[]{ Manifest.permission.RECORD_AUDIO }, 4731);
            }
        } catch (Exception e) {
            // Non-fatal — voice just won't have mic access until granted in app settings.
        }
        // Raw GNSS and device sensors, for the satellite / sky / sensors screens. The web
        // platform hands a page a position and nothing behind it -- no satellite list, no
        // signal strengths, no barometer -- so these can only come from here. Android only:
        // iOS exposes no raw satellite data to any app, so the web side checks for
        // window.GLSensors and simply shows nothing on the iPhones.
        try {
            sensorBridge = new SensorBridge(this);
            this.getBridge().getWebView().addJavascriptInterface(sensorBridge, "GLSensors");
        } catch (Exception e) {
            // Non-fatal: every other part of the app works without the instrument screens.
        }
        // Android Auto map (1.5.0): the page hands the truck screen its crew keys and picks.
        try { this.getBridge().getWebView().addJavascriptInterface(new GLCarBridge(this), "GLCar"); } catch (Exception e) {}
        // Home-screen walkie-talkie widget (1.5.19): crew/talk state out, tap actions in.
        try { this.getBridge().getWebView().addJavascriptInterface(new WalkieWidgetBridge(this), "GLWidget"); } catch (Exception e) {}
        try { WalkieWidgetStore.captureIntent(this, getIntent()); } catch (Exception e) {}
        // Expose the car-radio audio router to the web app (voice.js).
        try {
            audioRouter = new AudioRouter(this);
            this.getBridge().getWebView().addJavascriptInterface(audioRouter, "GLAudioRouter");
        } catch (Exception e) {
            // If the bridge/WebView isn't ready, voice still works — it just won't keep the radio on.
        }
        // Lets the web app ask a direct, authoritative question the vendored background-
        // geolocation plugin's own error reporting can't answer: is ACCESS_BACKGROUND_LOCATION
        // actually granted? The plugin only reports NOT_AUTHORIZED on a full permission denial —
        // "While using the app" (foreground-only) still lets addWatcher() succeed as long as the
        // Activity is open, so the reactive error path never catches the foreground-only case at
        // all. That silently broke reboot/swipe-away tracking (HeadlessTrackerService, the
        // background-geolocation plugin's own service) while looking completely fine during
        // normal foreground use — confirmed on-device 2026-07-20.
        try {
            this.getBridge().getWebView().addJavascriptInterface(new Object() {
                @JavascriptInterface
                public boolean hasBackgroundLocation() {
                    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return true; // no separate background permission before Android 10
                    return ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
                }
                // User setting (Settings → "Location notification icon"). Same mechanism as
                // GLAudioRouter.setVoiceNotificationVisible — see HeadlessTrackerService.setIconVisible
                // for why this only persists a preference rather than nudging the live service.
                @JavascriptInterface
                public void setLocationNotificationVisible(boolean visible) {
                    try { HeadlessTrackerService.setIconVisible(MainActivity.this, visible); } catch (Exception e) {}
                }
                // Read-only snapshot of the OS settings that decide whether background location
                // actually survives. We cannot CHANGE any of these — only report them — but
                // "why does X keep going offline" is unanswerable without them: every one of
                // these can silently kill background reporting while the app looks fine in the
                // foreground. Every field is independently try/caught so one unavailable API
                // can't blank the whole report.
                @JavascriptInterface
                public String settingsJson() {
                    java.util.ArrayList<String> p = new java.util.ArrayList<String>();
                    try {
                        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                        if (pm != null) {
                            p.add("\"saver\":" + pm.isPowerSaveMode());
                            // "Unrestricted" in the battery settings. Restricted/Optimised means
                            // Doze can freeze the process during long stationary stretches.
                            p.add("\"unrestricted\":" + (Build.VERSION.SDK_INT < 23
                                || pm.isIgnoringBatteryOptimizations(getPackageName())));
                        }
                    } catch (Exception e) {}
                    try {
                        ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
                        if (am != null && Build.VERSION.SDK_INT >= 28) {
                            p.add("\"bgRestricted\":" + am.isBackgroundRestricted());
                        }
                    } catch (Exception e) {}
                    try {
                        p.add("\"locFine\":" + (ContextCompat.checkSelfPermission(MainActivity.this,
                            Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED));
                        p.add("\"locAlways\":" + (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                            || ContextCompat.checkSelfPermission(MainActivity.this,
                               Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED));
                    } catch (Exception e) {}
                    try {
                        android.location.LocationManager lm =
                            (android.location.LocationManager) getSystemService(Context.LOCATION_SERVICE);
                        if (lm != null) p.add("\"gpsOn\":" + lm.isProviderEnabled(android.location.LocationManager.GPS_PROVIDER));
                    } catch (Exception e) {}
                    try {
                        // The OS's own opinion of how aggressively to throttle us. ACTIVE(10)/
                        // WORKING_SET(20) are healthy; FREQUENT(30), RARE(40) and RESTRICTED(45)
                        // progressively starve background work — this is the field that explains
                        // a phone whose settings all look correct but still goes quiet.
                        if (Build.VERSION.SDK_INT >= 28) {
                            android.app.usage.UsageStatsManager us =
                                (android.app.usage.UsageStatsManager) getSystemService(Context.USAGE_STATS_SERVICE);
                            if (us != null) p.add("\"bucket\":" + us.getAppStandbyBucket());
                        }
                    } catch (Exception e) {}
                    try {
                        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                        if (nm != null) p.add("\"notif\":" + nm.areNotificationsEnabled());
                    } catch (Exception e) {}
                    try {
                        android.os.BatteryManager bm = (android.os.BatteryManager) getSystemService(Context.BATTERY_SERVICE);
                        if (bm != null) {
                            p.add("\"batt\":" + bm.getIntProperty(android.os.BatteryManager.BATTERY_PROPERTY_CAPACITY));
                            p.add("\"charging\":" + bm.isCharging());
                        }
                    } catch (Exception e) {}
                    try {
                        p.add("\"mfr\":\"" + Build.MANUFACTURER.replace("\"", "") + "\"");
                        p.add("\"model\":\"" + Build.MODEL.replace("\"", "") + "\"");
                        p.add("\"sdk\":" + Build.VERSION.SDK_INT);
                    } catch (Exception e) {}
                    StringBuilder sb = new StringBuilder("{");
                    for (int i = 0; i < p.size(); i++) { if (i > 0) sb.append(","); sb.append(p.get(i)); }
                    return sb.append("}").toString();
                }
                // Android's own one-tap dialog: "Let GroundLink always run in the background?"
                // Allow = "Unrestricted" battery, without walking anyone through Settings.
                // That exemption is also what lets the background tracker start itself after
                // the app closes. Returns false if the dialog could not be shown, so the web
                // side can fall back to the App Info page.
                @JavascriptInterface
                public boolean requestUnrestrictedBattery() {
                    try {
                        if (Build.VERSION.SDK_INT < 23) return false;
                        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                        if (pm != null && pm.isIgnoringBatteryOptimizations(getPackageName())) return true;
                        Intent i = new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                        i.setData(android.net.Uri.parse("package:" + getPackageName()));
                        runOnUiThread(() -> { try { startActivity(i); } catch (Exception e) { Log.w(TAG, "battery dialog failed", e); } });
                        return true;
                    } catch (Exception e) { return false; }
                }
                // Version of this native shell, so the web app can offer features it adds.
                @JavascriptInterface
                public int nativeVersion() { return 24; }
                // NOTE: a direct deep-link straight to the Location permission's own picker
                // (Intent.ACTION_MANAGE_APP_PERMISSION) was tried and removed — confirmed
                // on-device 2026-07-20 that launching it throws SecurityException requiring
                // android.permission.GRANT_RUNTIME_PERMISSIONS, a signature|privileged permission
                // no third-party app can ever hold. resolveActivity() succeeds (the real system
                // screen does exist), but startActivity() is unconditionally blocked. Not
                // fixable from here — the generic App Info flow (_bgOpenAppSettings) is the only
                // way in for a regular app. Don't re-attempt this without a materially different
                // approach (e.g. actual confirmation from Android source, not just a doc search).
            }, "GLPermissions");
        } catch (Exception e) {
            // If unavailable, the JS side treats "can't check" as "don't nag" — no regression.
        }
        // Re-assert standby every time the visible app starts (fresh launch, or reopened after
        // having been swiped away) — demotes HeadlessTrackerService back down (tears down its
        // WebView/tracking, drops its notification) if a prior task removal had promoted it to
        // active, since the normal in-app path covers location again from here. Also associates
        // the service with THIS task so a future swipe-away reliably triggers onTaskRemoved().
        try { HeadlessTrackerService.startStandby(this); } catch (Exception e) {}
        // One-time cleanup: these two channel ids are 100% superseded (the visible/hidden-icon
        // split replaced "groundlink_headless" with "groundlink_headless_visible"/"_quiet"; the
        // vendored background-geolocation plugin's own patch replaced
        // "com.equimaps.capacitor_background_geolocation" with "..._quiet") and nothing will ever
        // post to them again — but Android never removes a channel on its own, so both lingered
        // forever in Settings > Notifications > Categories, showing as confusing duplicates next
        // to their still-used replacements (confirmed on-device 2026-07-21, "why are there
        // duplicate notifications?"). Deleting an app's own unused channel is safe; if the same
        // id were ever reintroduced later it would just come back as a fresh channel.
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                if (nm.getNotificationChannel("groundlink_headless") != null) nm.deleteNotificationChannel("groundlink_headless");
                if (nm.getNotificationChannel("com.equimaps.capacitor_background_geolocation") != null) nm.deleteNotificationChannel("com.equimaps.capacitor_background_geolocation");
            }
        } catch (Exception e) {}
        hideNavBar();
    }

    // Leaving with the Back button finishes this Activity but leaves the task in Recents, so
    // onTaskRemoved never fires — and the background-geolocation plugin stops the moment the
    // Activity is destroyed. Tracking simply ended until the app was reopened. Hand over to the
    // background tracker while we are still in front (onPause of a finishing Activity), when
    // Android still allows starting a location foreground service.
    @Override
    public void onPause() {
        super.onPause();
        // Nothing is looking at the instruments once we are behind something else, and these
        // listeners are the expensive kind. The page re-starts them when a screen reopens.
        try { if (sensorBridge != null) sensorBridge.stop(); } catch (Exception e) {}
        if (isFinishing() && !isChangingConfigurations()) {
            try { HeadlessTrackerService.startActive(this); } catch (Exception e) { Log.w(TAG, "handover on finish failed", e); }
        }
    }

    // The system destroying the Activity to reclaim memory (not a rotation, not Back) has the
    // same effect on the plugin. Try the same handover; with "Unrestricted" battery Android
    // allows it from the background, and if it refuses, the server's keep-alive push is the
    // next chance (GLMessagingService).
    @Override
    public void onDestroy() {
        try { if (sensorBridge != null) sensorBridge.stop(); } catch (Exception e) {}
        if (!isFinishing() && !isChangingConfigurations()) {
            try { HeadlessTrackerService.startActive(this); } catch (Exception e) { Log.w(TAG, "handover on destroy failed", e); }
        }
        super.onDestroy();
    }

    // HIDDEN, NOT CLOSED. Measured 2026-10-17 on this phone at 66 mph: with the app merely in
    // the background (Home pressed, screen locked) the WebView went dormant about two minutes
    // later -- native fixes, position writes and diag all stopped in the same second -- while
    // this service sat in STANDBY, because the handovers above only fire on finish/destroy.
    // Nothing wrote for the rest of the drive until the server's keep-alive push happened to
    // start the tracker. Life360 does not have a mode where being hidden means not reporting,
    // and neither should this.
    //
    // onStop is "no longer visible", which is exactly the boundary that matters: in front, the
    // page reports; not in front, the headless tracker reports. We are still inside Android's
    // post-foreground grace window here, so starting a location foreground service is allowed
    // even without the battery exemption. Rotation and finish are excluded -- finish is already
    // handled in onPause, and a configuration change comes straight back.
    @Override
    public void onStop() {
        super.onStop();
        if (!isFinishing() && !isChangingConfigurations()) {
            try { HeadlessTrackerService.startActive(this); } catch (Exception e) { Log.w(TAG, "handover on stop failed", e); }
        }
    }

    // Visible again (the counterpart of onStop): the in-app path is about to track, so the
    // background tracker steps down before the page even resumes.
    @Override
    public void onStart() {
        super.onStart();
        try { HeadlessTrackerService.startStandby(this); } catch (Exception e) {}
    }

    // Back in front: the in-app path is tracking again, so the background tracker steps down.
    // onCreate already did this for a fresh start; a resumed Activity never gets onCreate.
    @Override
    public void onResume() {
        super.onResume();
        try { HeadlessTrackerService.startStandby(this); } catch (Exception e) {}
        notifyWidgetAction();
        checkLiveWebBuild();
    }

    // The WebView HTTP cache is already LOAD_NO_CACHE, but the page service worker can still
    // hand back yesterday's HTML. After a walkie-talkie audio fix that left a phone dipping
    // the truck radio, resume must pick up the live build unless someone is holding Talk.
    private void checkLiveWebBuild() {
        try {
            this.getBridge().getWebView().evaluateJavascript(
                "(function(){try{"
                    + "if(!/GroundLinkNative/i.test(navigator.userAgent||''))return;"
                    + "fetch('version.json?t='+Date.now(),{cache:'no-store'}).then(function(r){return r&&r.ok?r.json():null}).then(function(j){"
                    + "if(!j||typeof j.build!=='number')return;"
                    + "var cur=+(window.APP_BUILD||0);"
                    + "if(!(j.build>cur))return;"
                    + "if(window._imTalking)return;"
                    + "location.replace('/?b='+j.build+'&t='+Date.now());"
                    + "}).catch(function(){});"
                    + "}catch(e){}})()",
                null);
        } catch (Exception e) {
            // Non-fatal — the in-page version watcher still offers the update.
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        try { WalkieWidgetStore.captureIntent(this, intent); } catch (Exception e) {}
        notifyWidgetAction();
    }

    // Tell the page a widget tap is waiting. Cold start also polls from JS, because the
    // WebView may not have finished loading when the Activity first resumes.
    private void notifyWidgetAction() {
        try {
            if (WalkieWidgetStore.peekActionJson(this).isEmpty()) return;
            this.getBridge().getWebView().evaluateJavascript(
                "try{window._glWidgetHandle&&window._glWidgetHandle()}catch(e){}", null);
        } catch (Exception e) {}
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // Re-hide after the bar transiently returns (dialogs, swipe-to-reveal, app resume).
        if (hasFocus) hideNavBar();
    }

    // Immersive: hide BOTH the bottom Android navigation bar and the top status bar (clock/
    // battery/signal) so the map uses the full screen and the app's own topbar isn't fighting
    // for space with a second, redundant bar above it (confirmed on-device 2026-07-22 — the
    // status bar was sitting directly above the app's topbar, eating into map height for no
    // real benefit on a full-screen map app). #topbar's own CSS already reserves
    // safe-area-inset-top via padding, so hiding the status bar just makes that inset collapse
    // to ~0 automatically — no web-side change needed. Swipe from either edge reveals the bars
    // briefly, then they auto-hide again (BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE).
    private void hideNavBar() {
        try {
            WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (c != null) {
                c.hide(WindowInsetsCompat.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } catch (Exception e) {
            // Older devices / unexpected state — just leave the bars as they are.
        }
    }
}
