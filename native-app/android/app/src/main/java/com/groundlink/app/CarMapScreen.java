package com.groundlink.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Rect;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.car.app.AppManager;
import androidx.car.app.CarContext;
import androidx.car.app.CarToast;
import androidx.car.app.Screen;
import androidx.car.app.SurfaceCallback;
import androidx.car.app.SurfaceContainer;
import androidx.car.app.model.Action;
import androidx.car.app.model.ActionStrip;
import androidx.car.app.model.CarIcon;
import androidx.car.app.model.Template;
import androidx.car.app.navigation.model.NavigationTemplate;
import androidx.core.graphics.drawable.IconCompat;
import androidx.lifecycle.DefaultLifecycleObserver;
import androidx.lifecycle.LifecycleOwner;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The truck-screen crew map (Android 1.5.0, 2026-11-25; Jace: "my biggest want is to be able to see
 * the other crew members on the screen while I'm driving").
 *
 * Camera (1.5.15): one switch in the toolbar, Everyone / My picks / Follow me. Everyone and My
 * picks centre on the middle of the group (anyone 100+ miles away left out); Follow me keeps the
 * truck on screen, close in. The zoom buttons on the right: AUTO (gold) = the map zooms itself;
 * + / - = it keeps your zoom until AUTO is tapped. Dragging the map stops the camera until one of
 * the switch buttons or AUTO is tapped (no more 30-second snap-back).
 * Positions come from the server every 2 s with this phone's car key for the crew; the truck's own
 * dot comes straight from this phone's GPS once a second (1.5.6), and every dot glides between fixes.
 */
public class CarMapScreen extends Screen implements SurfaceCallback, DefaultLifecycleObserver {
    private static final String TAG = "GLCarMap";
    private static final int MODE_ALL = 0, MODE_PICKS = 1, MODE_ME = 2;
    private static final long POLL_MS = 2000, PAUSE_MS = 30000, EXTRA_MS = 30000;
    private long lastExtraAt = 0;
    private boolean loggedData = false;
    private volatile boolean loggedHttp = false;

    private final CarMapRenderer map = new CarMapRenderer();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private int mode = MODE_ALL;
    // 1.5.12: Follow me and Heading up are their own buttons now. heading = the truck's last
    // direction of travel from this phone's GPS (degrees), -1 until it has moved.
    private boolean follow = false, headingUp = false, loggedTap = false;
    /** 1.5.17: "I need to tap a pin and follow that person" (Jace, 2026-12-14). The uid the camera
     *  is locked on, or null. Tapping that person again opens their Directions card; any view
     *  button (Everyone / My picks / Follow me) lets go. */
    private String followUid = null;
    private int orient = 0;     // 1.5.14: 0 North up, 1 Heading up, 2 3D view (heading up, tipped back)
    private double heading = -1, speedMph = 0;
    private long pausedUntil = 0;
    /** 1.5.15: true = the map picks the zoom; false = it keeps manualZ (set with + / -). */
    private boolean autoZoom = true;
    private double manualZ = 14;
    private boolean running = false, fetching = false;
    private String crewKey = "", crewName = "";
    private boolean warnedNoKey = false, warnedNoPicks = false;

    public CarMapScreen(@NonNull CarContext ctx) {
        super(ctx);
        getLifecycle().addObserver(this);
        SharedPreferences sp = prefs();
        mode = sp.getInt("mode", MODE_ALL);
        if (mode == MODE_ME) { mode = MODE_ALL; follow = true; }       // the old "Me" camera = Follow me
        follow = sp.getBoolean("follow", follow);
        orient = sp.getInt("orient", sp.getBoolean("hdg", false) ? 1 : 0);
        headingUp = orient >= 1;
        map.tTilt = map.tilt = orient == 2 ? TILT : 0;
        map.base = sp.getInt("base", sp.getBoolean("sat", true) ? 0 : 2);
        map.night = true;
        try { map.night = getCarContext().isDarkMode(); } catch (Throwable t) {}
        map.crewLoading = true;
        map.onFrame = this::frameCam;
    }

    // ── 1.5.6: smooth motion ──
    // Before, each 5-second answer from the server put every dot straight onto its newest fix, so
    // a truck at 50 mph hopped 300-700 ft at a time and the camera hopped with it. Now each dot
    // glides: carried forward at its reported speed along the line of its last two fixes, and
    // eased onto each new fix. The truck's own dot uses this phone's GPS directly, once a second.
    private long lastAim = 0;
    private void frameCam() {
        long t = System.currentTimeMillis();
        map.pausedUntil = pausedUntil;
        map.tRot = headingUp && heading >= 0 ? heading : 0;
        if (t < pausedUntil) return;
        if (follow || t - lastAim > 250) { lastAim = t; aimCamera(); }
    }
    private CarMapRenderer.Person myFix = null;
    private android.location.LocationManager lm = null;
    private android.location.LocationListener ll = null;
    private void startGps() {
        try {
            if (androidx.core.content.ContextCompat.checkSelfPermission(getCarContext(), android.Manifest.permission.ACCESS_FINE_LOCATION)
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
            lm = (android.location.LocationManager) getCarContext().getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) return;
            ll = this::onMyLocation;
            lm.requestLocationUpdates(android.location.LocationManager.GPS_PROVIDER, 1000L, 0f, ll, Looper.getMainLooper());
            CarLog.step("truck gps on");
        } catch (Throwable t) { CarLog.error("gps", t); }
    }
    private void stopGps() {
        try { if (lm != null && ll != null) lm.removeUpdates(ll); } catch (Throwable t) {}
        ll = null;
    }
    private void onMyLocation(android.location.Location loc) {
        if (loc == null || (loc.hasAccuracy() && loc.getAccuracy() > 60)) return;
        if (loc.hasBearing() && loc.hasSpeed() && loc.getSpeed() > 2.0f) heading = loc.getBearing();
        speedMph = loc.hasSpeed() ? loc.getSpeed() * 2.23694 : 0;
        map.myHeading = speedMph > 3 && heading >= 0 ? heading : -1;
        long now = System.currentTimeMillis();
        CarMapRenderer.Person m = new CarMapRenderer.Person();
        m.fLat = loc.getLatitude(); m.fLng = loc.getLongitude(); m.fx = now; m.fixAt = now;
        if (loc.hasSpeed() && loc.hasBearing() && loc.getSpeed() > 1.3f) {
            double ms = loc.getSpeed(), br = Math.toRadians(loc.getBearing());
            m.vLat = ms * Math.cos(br) / 111320.0 / 1000.0;
            m.vLng = ms * Math.sin(br) / (111320.0 * Math.cos(Math.toRadians(m.fLat))) / 1000.0;
        }
        myFix = m;
        for (CarMapRenderer.Person p : map.people) if (p.me) { CarMapRenderer.place(p, now); useLocal(p, now, true); }
        map.requestDraw();
    }
    /** Put the phone's own GPS fix on p, easing from where p is drawn now (when it has a spot). */
    private void useLocal(CarMapRenderer.Person p, long now, boolean hadSpot) {
        double dLat = p.lat, dLng = p.lng;
        p.fLat = myFix.fLat; p.fLng = myFix.fLng; p.vLat = myFix.vLat; p.vLng = myFix.vLng;
        p.fx = myFix.fx; p.fixAt = myFix.fixAt; p.corrAt = 0;
        CarMapRenderer.place(p, now);
        double oa = dLat - p.lat, ob = dLng - p.lng;
        if (hadSpot && Math.abs(oa) < 0.01 && Math.abs(ob) < 0.01) { p.oLat = oa; p.oLng = ob; p.corrAt = now; CarMapRenderer.place(p, now); }
    }
    /** A crew member's fix from the server. Same fix as last time: keep gliding as before. A new
     *  fix: speed from the server, direction from the last two fixes, eased in from the drawn spot. */
    private void useFix(CarMapRenderer.Person p, CarMapRenderer.Person prev, long fx, long fixAt, double mph, long now) {
        if (prev != null && prev.fx == fx) { CarMapRenderer.copyMotion(prev, p); return; }
        double la = p.lat, ln = p.lng;
        p.fLat = la; p.fLng = ln; p.fx = fx; p.fixAt = Math.min(fixAt, now); p.vLat = p.vLng = 0; p.corrAt = 0;
        if (prev != null) {     // 1.5.14: this person's usual gap between reports
            long gap = prev.fx > 0 ? fx - prev.fx : 0;
            p.cad = gap >= 1000 && gap <= 60000 ? (prev.cad > 0 ? (long) (0.7 * prev.cad + 0.3 * gap) : gap) : prev.cad;
        }
        if (prev != null && "live".equals(p.tone) && mph >= 3 && prev.fx > 0 && fx - prev.fx >= 1000 && fx - prev.fx <= 60000) {
            double cos = Math.cos(Math.toRadians(la));
            double n = (la - prev.fLat) * 111320.0, e = (ln - prev.fLng) * 111320.0 * cos, d = Math.hypot(n, e);
            if (d > 15) {
                double ms = Math.min(mph, 100) * 0.44704;
                p.vLat = ms * (n / d) / 111320.0 / 1000.0;
                p.vLng = ms * (e / d) / (111320.0 * cos) / 1000.0;
            }
        }
        CarMapRenderer.place(p, now);
        if (prev != null) {
            double oa = prev.lat - p.lat, ob = prev.lng - p.lng;
            if (Math.abs(oa) < 0.01 && Math.abs(ob) < 0.01) { p.oLat = oa; p.oLng = ob; p.corrAt = now; CarMapRenderer.place(p, now); }
        }
    }

    private SharedPreferences prefs() { return getCarContext().getSharedPreferences(GLCarBridge.PREFS, Context.MODE_PRIVATE); }
    private JSONObject cfg() {
        try { return new JSONObject(prefs().getString("cfg", "{}")); } catch (Exception e) { return new JSONObject(); }
    }

    // ── lifecycle ──
    @Override public void onCreate(@NonNull LifecycleOwner o) {
        try { getCarContext().getCarService(AppManager.class).setSurfaceCallback(this); CarLog.step("surface callback set"); }
        catch (Throwable t) { CarLog.error("setSurfaceCallback", t); lastError = t; }
    }
    private Throwable lastError = null;
    private boolean loggedTemplate = false;
    /** A plain screen that says what went wrong, instead of Android Auto's generic error. */
    static Screen errorScreen(@NonNull CarContext ctx, Throwable t) {
        final String why = String.valueOf(t);
        return new Screen(ctx) {
            @NonNull @Override public Template onGetTemplate() {
                return new androidx.car.app.model.MessageTemplate.Builder("The map hit a problem: " + (why.length() > 300 ? why.substring(0, 300) : why))
                    .setTitle("GroundLink").setHeaderAction(Action.APP_ICON).build();
            }
        };
    }
    @Override public void onStart(@NonNull LifecycleOwner o) { running = true; startGps(); poll(); }
    @Override public void onStop(@NonNull LifecycleOwner o) { running = false; stopGps(); main.removeCallbacksAndMessages(null); }
    @Override public void onDestroy(@NonNull LifecycleOwner o) { map.shutdown(); io.shutdownNow(); }

    // ── template: top buttons + map buttons ──
    @NonNull
    @Override
    public Template onGetTemplate() {
        try {
            Template t = buildTemplate();
            if (!loggedTemplate) { loggedTemplate = true; CarLog.step("template built"); }
            return t;
        } catch (Throwable t) {
            CarLog.error("onGetTemplate", t);
            String why = String.valueOf(t);
            return new androidx.car.app.model.MessageTemplate.Builder("The map hit a problem: " + (why.length() > 300 ? why.substring(0, 300) : why))
                .setTitle("GroundLink").setHeaderAction(Action.APP_ICON).build();
        }
    }
    private Template buildTemplate() {
        // 1.5.12: "Now buttons are duplicated" (Jace, 2026-11-28). Everything lives in the map's own
        // toolbar; Android Auto's top row (shown when the screen is touched, and required) holds only
        // the crew list, and its side buttons only zoom.
        try { map.night = getCarContext().isDarkMode(); } catch (Throwable t) {}
        syncDock();
        ActionStrip top = new ActionStrip.Builder()
            .addAction(new Action.Builder().setTitle("Crew").setIcon(icon(R.drawable.ic_car_crew)).setOnClickListener(this::openPeople).build())
            .addAction(new Action.Builder().setTitle("Me").setIcon(icon(R.drawable.ic_car_me)).setOnClickListener(() -> setView(2)).build())
            .build();
        ActionStrip mapStrip = new ActionStrip.Builder()
            .addAction(Action.PAN)
            .build();
        return new NavigationTemplate.Builder().setActionStrip(top).setMapActionStrip(mapStrip).build();
    }
    private CarIcon icon(int res) { return new CarIcon.Builder(IconCompat.createWithResource(getCarContext(), res)).build(); }

    private void syncDock() {
        JSONArray crews = cfg().optJSONArray("crews");
        map.multiCrew = crews != null && crews.length() > 1;
        map.picks = mode == MODE_PICKS; map.follow = follow; map.headingUp = headingUp; map.threeD = orient == 2;
        map.pausedUntil = pausedUntil; map.autoZoom = autoZoom;
        map.requestDraw();
    }
    private void toast(String t) { CarToast.makeText(getCarContext(), t, CarToast.LENGTH_SHORT).show(); }
    /** 1.5.15: the Everyone / My picks / Follow me switch. Tapping the one that is already on
     *  after a drag brings the camera back. A new view starts on AUTO zoom. */
    private void setView(int v) {
        if (followUid != null) { followUid = null; follow = !(v == 2); }   // let go of the person; force the switch below
        int cur = follow ? 2 : mode == MODE_PICKS ? 1 : 0;
        if (v == cur) {
            if (System.currentTimeMillis() < pausedUntil) resume(v == 2 ? "Back to you" : v == 1 ? "Back to your picks" : "Back to everyone");
            return;
        }
        follow = v == 2;
        if (v != 2) mode = v == 1 ? MODE_PICKS : MODE_ALL;
        prefs().edit().putInt("mode", mode).putBoolean("follow", follow).apply();
        pausedUntil = 0; warnedNoPicks = false; autoZoom = true;
        syncDock(); aimCamera();
    }
    /** + / - on the map: glide one step and keep that zoom until AUTO. */
    private void railZoom(int dir) {
        manualZ = Math.max(3, Math.min(18, Math.round((autoZoom ? map.tZoom : manualZ) * 2) / 2.0 + dir));
        autoZoom = false;
        if (System.currentTimeMillis() < pausedUntil) map.zoomTo(manualZ); else aimCamera();
        syncDock();
    }
    private void autoOn() { autoZoom = true; pausedUntil = 0; syncDock(); aimCamera(); }
    static final double TILT = 38;
    /** North up -> Heading up -> 3D view -> North up. */
    private void toggleOrient() {
        orient = (orient + 1) % 3;
        headingUp = orient >= 1;
        prefs().edit().putInt("orient", orient).apply();
        toast(orient == 0 ? "North up" : orient == 2 ? "3D view" : heading >= 0 ? "Heading up" : "Heading up: turns once the truck is moving");
        map.tRot = headingUp && heading >= 0 ? heading : 0;
        map.tTilt = orient == 2 ? TILT : 0;
        syncDock(); aimCamera();
    }
    /** Satellite 1 (Mapbox) -> Satellite 2 (Esri) -> Road map. */
    private void toggleStyle() {
        map.base = (map.base + 1) % 3;
        prefs().edit().putInt("base", map.base).apply();
        toast(map.base == 0 ? "Satellite 1" : map.base == 1 ? "Satellite 2" : "Road map");
        syncDock();
    }
    /** After a drag: the lit camera button snaps the map back. */
    private void resume(String msg) { pausedUntil = 0; map.pausedUntil = 0; toast(msg); syncDock(); aimCamera(); }

    // ── surface ──
    @Override public void onSurfaceAvailable(@NonNull SurfaceContainer s) {
        try {
            CarLog.step("surface " + s.getWidth() + "x" + s.getHeight() + " dpi " + s.getDpi());
            map.setSurface(s.getSurface(), s.getWidth(), s.getHeight(), s.getDpi());
            aimCamera();
        } catch (Throwable t) { CarLog.error("onSurfaceAvailable", t); }
    }
    @Override public void onSurfaceDestroyed(@NonNull SurfaceContainer s) { map.clearSurface(); }
    @Override public void onVisibleAreaChanged(@NonNull Rect r) { map.visible.set(r); aimCamera(); map.requestDraw(); }
    @Override public void onStableAreaChanged(@NonNull Rect r) { map.stable.set(r); aimCamera(); }
    @Override public void onScroll(float dx, float dy) {
        if (map.picker != null) return;
        if (pausedUntil != Long.MAX_VALUE) { pausedUntil = Long.MAX_VALUE; syncDock(); }
        map.panBy(dx, dy);
    }
    @Override public void onFling(float vx, float vy) { }
    @Override public void onScale(float fx, float fy, float f) {
        if (map.picker != null || f <= 0) return;
        map.zoomBy(Math.log(f) / Math.log(2), fx, fy);
        manualZ = map.zoom; if (autoZoom) { autoZoom = false; syncDock(); }
    }
    @Override public void onClick(float x, float y) {
        String b = map.dockHit(x, y);
        if (b != null) {
            if (!loggedTap) { loggedTap = true; CarLog.step("toolbar tap " + b); }
            switch (b) {
                case "crew": openCrews(); break;
                case "all": setView(0); break;
                case "picks": setView(1); break;
                case "me": setView(2); break;
                case "orient": toggleOrient(); break;
                case "style": toggleStyle(); break;
                case "zin": railZoom(1); break;
                case "zout": railZoom(-1); break;
                case "auto": autoOn(); break;
                case "pk_close": map.picker = null; break;
                case "pk_none": break;
                default:
                    if (b.startsWith("pk:")) {
                        String k = b.substring(3); map.picker = null;
                        JSONObject c = cfg();
                        if (!k.equals(activeCrew(c))) pickCrew(k, c.optString("cur", ""));
                    }
                    break;
            }
            map.drawNow();
            return;
        }
        if (map.inDock(x, y)) return;
        CarMapRenderer.Person p = map.hit(x, y);
        if (p == null) return;
        if (p.me) { setView(2); map.drawNow(); return; }
        if (p.uid != null && p.uid.equals(followUid)) {
            getScreenManager().push(new CarPersonScreen(getCarContext(), p.name, personLine(p, meOf()), p.lat, p.lng));
            return;
        }
        followUid = p.uid; follow = false; pausedUntil = 0; autoZoom = true;
        String nm = p.name == null || p.name.trim().isEmpty() ? "them" : p.name;
        toast("Following " + nm + ". Tap again for directions");
        syncDock(); aimCamera(); map.drawNow();
    }
    private CarMapRenderer.Person meOf() { CarMapRenderer.Person me = null; for (CarMapRenderer.Person q : map.people) if (q.me) me = q; return me; }
    private String personLine(CarMapRenderer.Person p, CarMapRenderer.Person me) {
        Double mi = me == null ? null : miles(me.lat, me.lng, p.lat, p.lng);
        CarHonesty.Presence pr = new CarHonesty.Presence(
            p.tone == null ? "last" : p.tone,
            p.tone == null ? "last" : p.tone,
            p.honesty == null ? "Last seen" : p.honesty,
            p.status == null ? "" : p.status,
            "live".equals(p.tone), p.moving, "last".equals(p.tone));
        return CarFormat.crewLine(pr, p.spd, mi, p.ageMs);
    }
    /** "Crew list": everyone but you, closest first; tap one for Directions. */
    private void openPeople() {
        final CarMapRenderer.Person me = meOf();
        List<CarMapRenderer.Person> ps = new ArrayList<>();
        for (CarMapRenderer.Person q : map.people) if (!q.me) ps.add(q);
        if (me != null) java.util.Collections.sort(ps, (x, y) -> Double.compare(miles(me.lat, me.lng, x.lat, x.lng), miles(me.lat, me.lng, y.lat, y.lng)));
        androidx.car.app.model.ItemList.Builder lb = new androidx.car.app.model.ItemList.Builder();
        int n = 0;
        for (final CarMapRenderer.Person q : ps) {
            if (n >= 6) break;
            String nm = CarFormat.crewTitle(q.name);
            final String ln = personLine(q, me);
            androidx.car.app.model.Row.Builder rb = new androidx.car.app.model.Row.Builder().setTitle(nm);
            if (!ln.isEmpty()) rb.addText(ln);
            if (q.status != null && !q.status.isEmpty() && (q.honesty == null || !ln.contains(q.status))) rb.addText(q.status);
            rb.setOnClickListener(() -> getScreenManager().push(new CarPersonScreen(getCarContext(), q.name, ln, q.lat, q.lng)));
            lb.addItem(rb.build()); n++;
        }
        if (n == 0) lb.setNoItemsMessage(map.waitingForPhone ? "Open GroundLink on your phone and join a crew" : map.reconnecting ? "Reconnecting to crew…" : "No one else in this crew is on the map right now");
        final String title = map.crewName == null || map.crewName.isEmpty() ? "Crew" : map.crewName;
        getScreenManager().push(new Screen(getCarContext()) {
            @NonNull @Override public Template onGetTemplate() {
                return new androidx.car.app.model.ListTemplate.Builder().setTitle(title).setHeaderAction(Action.BACK).setSingleList(lb.build()).build();
            }
        });
    }

    // ── crews ──
    /** The crew the truck shows: the phone's crew, unless one was picked on the truck screen since
     *  the phone last changed crews. */
    private String activeCrew(JSONObject c) {
        String phone = c.optString("cur", "");
        SharedPreferences sp = prefs();
        String ov = sp.getString("car_cur", ""), base = sp.getString("car_cur_base", "");
        if (!ov.isEmpty() && !base.equals(phone)) { sp.edit().remove("car_cur").remove("car_cur_base").apply(); ov = ""; }
        return ov.isEmpty() ? phone : ov;
    }
    /** 1.5.15: big cards drawn on the map ("the crew picker is very plain"). The crew on screen is
     *  filled in right away; the others are asked for once each, in the background. */
    private void openCrews() {
        final JSONObject c = cfg();
        JSONArray crews = c.optJSONArray("crews"); if (crews == null || crews.length() == 0) return;
        String cur = activeCrew(c);
        final String uid = c.optString("uid", ""), site = c.optString("site", CarChat.SITE);
        final List<CarMapRenderer.CrewCard> cards = new ArrayList<>();
        final CarMapRenderer.Person me = meOf();
        for (int i = 0; i < crews.length() && i < 6; i++) {
            JSONObject cr = crews.optJSONObject(i); if (cr == null) continue;
            final CarMapRenderer.CrewCard cc = new CarMapRenderer.CrewCard();
            cc.key = cr.optString("k"); cc.name = cr.optString("n", cc.key); cc.cur = cc.key.equals(cur);
            if (cc.key.isEmpty()) continue;
            if (cc.cur) {
                Map<String, Long> ages = new HashMap<>();
                fillCard(cc, map.people, me, ages);
            } else {
                final String tok = cr.optString("tok", "");
                if (tok.isEmpty() || uid.isEmpty()) { cc.loading = false; cc.failed = true; }
                else new Thread(() -> {
                    JSONObject res = null;
                    try {
                        JSONObject body = new JSONObject().put("group", cc.key).put("uid", uid).put("tok", tok);
                        HttpURLConnection con = (HttpURLConnection) new URL(site + "/api/car/crew").openConnection();
                        con.setRequestMethod("POST"); con.setDoOutput(true);
                        con.setConnectTimeout(8000); con.setReadTimeout(10000);
                        con.setRequestProperty("Content-Type", "application/json");
                        try (OutputStream os = con.getOutputStream()) { os.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
                        if (con.getResponseCode() == 200) {
                            java.io.InputStream in = con.getInputStream();
                            byte[] buf = new byte[8192]; java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(); int n;
                            while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                            res = new JSONObject(bo.toString("UTF-8"));
                        }
                        con.disconnect();
                    } catch (Exception e) { Log.w(TAG, "picker fetch failed: " + e); }
                    final JSONObject fr = res;
                    main.post(() -> {
                        try {
                            JSONArray arr = fr != null && fr.optBoolean("ok") ? fr.optJSONArray("people") : null;
                            if (arr == null) { cc.loading = false; cc.failed = true; }
                            else {
                                long now = fr.optLong("now", System.currentTimeMillis());
                                List<CarMapRenderer.Person> ps = new ArrayList<>(); Map<String, Long> ages = new HashMap<>();
                                for (int j = 0; j < arr.length(); j++) {
                                    JSONObject u = arr.optJSONObject(j); if (u == null) continue;
                                    CarMapRenderer.Person p = new CarMapRenderer.Person();
                                    p.uid = u.optString("u"); p.me = u.optInt("me") == 1; p.name = u.optString("n");
                                    p.lat = u.optDouble("lat"); p.lng = u.optDouble("lng"); p.color = color(u.optString("c"), p.uid);
                                    applyHonesty(p, u, now); ages.put(p.uid, p.ageMs);
                                    ps.add(p);
                                }
                                fillCard(cc, ps, me, ages);
                            }
                        } catch (Throwable t) { cc.loading = false; cc.failed = true; }
                        map.requestDraw();
                    });
                }).start();
            }
            cards.add(cc);
        }
        map.picker = cards;
        map.drawNow();
    }
    /** Counts, faces (people moving first) and "Closest: X, 0.6 mi" or "Last seen 2 days ago". */
    private void fillCard(CarMapRenderer.CrewCard cc, List<CarMapRenderer.Person> ps, CarMapRenderer.Person me, Map<String, Long> ages) {
        cc.live = 0; cc.quiet = 0; cc.faces = new ArrayList<>();
        List<CarMapRenderer.Person> quiet = new ArrayList<>();
        CarMapRenderer.Person best = null; double bd = Double.MAX_VALUE; long newest = Long.MAX_VALUE;
        for (CarMapRenderer.Person p : ps) {
            if ("live".equals(p.tone)) { cc.live++; if (!p.me) cc.faces.add(p); } else { cc.quiet++; quiet.add(p); }
            Long ag = ages.get(p.uid); if (ag != null && !p.me) newest = Math.min(newest, ag);
            if ("live".equals(p.tone) && !p.me && me != null) { double d = miles(me.lat, me.lng, p.lat, p.lng); if (d < bd) { bd = d; best = p; } }
        }
        cc.faces.addAll(quiet);
        if (best != null) {
            String nm = best.name == null || best.name.trim().isEmpty() ? "?" : best.name.trim();
            String dist = bd < 0.2 ? Math.round(bd * 5280) + " ft" : bd < 10 ? String.format(java.util.Locale.US, "%.1f mi", bd) : Math.round(bd) + " mi";
            cc.near = "Closest: " + nm + ", " + dist;
        } else if (cc.live == 0 && newest != Long.MAX_VALUE) cc.near = "Last seen " + ago(newest);
        else cc.near = "";
        cc.loading = false;
    }
    private void pickCrew(String k, String phoneCur) {
        prefs().edit().putString("car_cur", k).putString("car_cur_base", phoneCur).apply();
        map.people = new ArrayList<>(); map.trails = new HashMap<>(); map.pins = new ArrayList<>(); map.pinNames = new ArrayList<>();
        lastExtraAt = 0; pausedUntil = 0; warnedNoPicks = false;
        map.requestDraw(); poll();
    }

    // ── data ──
    private void poll() {
        if (!running) return;
        main.removeCallbacks(pollRun);
        fetch();
        main.postDelayed(pollRun, POLL_MS);
    }
    private final Runnable pollRun = this::poll;

    private void fetch() {
        if (fetching) return;
        final JSONObject c = cfg();
        final String uid = c.optString("uid", ""), site = c.optString("site", CarChat.SITE);
        String cur = activeCrew(c);
        JSONArray crews = c.optJSONArray("crews");
        String tok = "", name = "";
        if (crews != null) for (int i = 0; i < crews.length(); i++) {
            JSONObject cr = crews.optJSONObject(i); if (cr == null) continue;
            if (cr.optString("k").equals(cur)) { tok = cr.optString("tok"); name = cr.optString("n"); }
        }
        if (uid.isEmpty() || cur.isEmpty() || tok.isEmpty()) {
            map.waitingForPhone = true; map.crewLoading = false; map.requestDraw();
            if (!warnedNoKey) { warnedNoKey = true; CarLog.step("no car key yet: uid=" + !uid.isEmpty() + " crew=" + !cur.isEmpty() + " key=" + !tok.isEmpty()); CarToast.makeText(getCarContext(), "Open GroundLink on your phone and go into a crew", CarToast.LENGTH_LONG).show(); }
            return;
        }
        map.waitingForPhone = false;
        if (!cur.equals(crewKey)) lastExtraAt = 0;
        crewKey = cur; crewName = name;
        final String fTok = tok, fCur = cur;
        final boolean extra = System.currentTimeMillis() - lastExtraAt > EXTRA_MS;
        if (extra) lastExtraAt = System.currentTimeMillis();
        fetching = true;
        io.execute(() -> {
            JSONObject res = null;
            try {
                JSONObject body = new JSONObject().put("group", fCur).put("uid", uid).put("tok", fTok);
                if (extra) body.put("extra", 1);
                if (extra && System.currentTimeMillis() - lastAvaAt > 600000L) { lastAvaAt = System.currentTimeMillis(); body.put("ava", 1); }
                HttpURLConnection con = (HttpURLConnection) new URL(site + "/api/car/crew").openConnection();
                con.setRequestMethod("POST"); con.setDoOutput(true);
                con.setConnectTimeout(8000); con.setReadTimeout(10000);
                con.setRequestProperty("Content-Type", "application/json");
                try (OutputStream os = con.getOutputStream()) { os.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
                if (con.getResponseCode() == 200) {
                    java.io.InputStream in = con.getInputStream();
                    byte[] buf = new byte[8192]; java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(); int n;
                    while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                    res = new JSONObject(bo.toString("UTF-8"));
                } else { int hc = con.getResponseCode(); Log.w(TAG, "crew HTTP " + hc); if (!loggedHttp) { loggedHttp = true; CarLog.step("crew HTTP " + hc); } }
                con.disconnect();
            } catch (Exception e) { Log.w(TAG, "crew fetch failed: " + e); }
            final JSONObject fr = res;
            main.post(() -> {
                fetching = false;
                if (fr == null || !fr.optBoolean("ok")) { if (extra) lastExtraAt = 0; map.reconnecting = true; map.crewLoading = false; map.requestDraw(); return; }
                map.reconnecting = false; map.crewLoading = false;
                if (!fCur.equals(crewKey)) return;          // the crew was switched while this was in flight
                try { apply(fr, c); if (!loggedData) { loggedData = true; CarLog.step("crew data: " + map.people.size() + " people"); } }
                catch (Throwable t) { CarLog.error("apply", t); }
            });
        });
    }

    private long lastAvaAt = 0;
    /** 1.5.8: profile photos, as data: URLs (or https) per person; decoded off the main thread. */
    private void takePhotos(JSONObject av) {
        if (av == null) return;
        final JSONObject a = av;
        new Thread(() -> {
            java.util.Iterator<String> it = a.keys();
            java.util.Map<String, android.graphics.Bitmap> got = new java.util.HashMap<>();
            while (it.hasNext()) {
                String id = it.next(); String v = a.optString(id, "");
                try {
                    byte[] bytes = null;
                    if (v.startsWith("data:")) { int cm = v.indexOf(','); if (cm > 0) bytes = android.util.Base64.decode(v.substring(cm + 1), android.util.Base64.DEFAULT); }
                    else if (v.startsWith("https://")) {
                        java.net.HttpURLConnection hc = (java.net.HttpURLConnection) new java.net.URL(v).openConnection();
                        hc.setConnectTimeout(8000); hc.setReadTimeout(8000);
                        try (java.io.InputStream in = hc.getInputStream()) {
                            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(); byte[] buf = new byte[8192]; int n;
                            while ((n = in.read(buf)) > 0 && bo.size() < 400000) bo.write(buf, 0, n);
                            bytes = bo.toByteArray();
                        }
                    }
                    if (bytes == null) continue;
                    // Shrink to about 128 px: a marker is never bigger, and a full-size photo is
                    // the kind of thing the hardware canvas refuses to draw.
                    android.graphics.BitmapFactory.Options o = new android.graphics.BitmapFactory.Options();
                    o.inJustDecodeBounds = true;
                    android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o);
                    int ss = 1; while (Math.max(o.outWidth, o.outHeight) / (ss * 2) >= 128) ss *= 2;
                    o = new android.graphics.BitmapFactory.Options(); o.inSampleSize = ss;
                    android.graphics.Bitmap b = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o);
                    if (b != null && Math.max(b.getWidth(), b.getHeight()) > 160) {
                        float f = 160f / Math.max(b.getWidth(), b.getHeight());
                        b = android.graphics.Bitmap.createScaledBitmap(b, Math.max(1, Math.round(b.getWidth() * f)), Math.max(1, Math.round(b.getHeight() * f)), true);
                    }
                    if (b != null && b.getConfig() == android.graphics.Bitmap.Config.HARDWARE) b = b.copy(android.graphics.Bitmap.Config.ARGB_8888, false);
                    if (b != null) got.put(id, b);
                } catch (Throwable t) {}
            }
            main.post(() -> { map.photos.putAll(got); map.requestDraw(); });
            try { CarLog.step("photos decoded: " + got.size()); } catch (Throwable t) {}
        }).start();
    }

    private void apply(JSONObject r, JSONObject c) {
        map.crewName = r.optString("name", "");
        takePhotos(r.optJSONObject("ava"));
        JSONArray rds = r.optJSONArray("roads");
        if (rds != null) {
            List<double[][]> rl = new ArrayList<>(); List<String> rn = new ArrayList<>();
            for (int i = 0; i < rds.length(); i++) {
                JSONObject q = rds.optJSONObject(i); if (q == null) continue;
                JSONArray pts = q.optJSONArray("pts"); if (pts == null || pts.length() < 2) continue;
                double[][] a = new double[pts.length()][];
                for (int j = 0; j < pts.length(); j++) { JSONArray pp = pts.optJSONArray(j); a[j] = new double[]{ pp.optDouble(0), pp.optDouble(1) }; }
                rl.add(a); rn.add(q.optString("n", ""));
            }
            map.crewRoads = rl; map.crewRoadNames = rn;
        }
        JSONArray rnm = r.optJSONArray("roadNames");
        if (rnm != null) {
            List<double[]> mids = new ArrayList<>(); List<String> tx = new ArrayList<>();
            for (int i = 0; i < rnm.length(); i++) {
                JSONObject q = rnm.optJSONObject(i); if (q == null) continue;
                JSONArray m = q.optJSONArray("mid"); if (m == null) continue;
                mids.add(new double[]{ m.optDouble(0), m.optDouble(1) }); tx.add(q.optString("n", ""));
            }
            map.nameMids = mids; map.nameTxt = tx;
        }
        JSONArray arr = r.optJSONArray("people"); if (arr == null) return;
        long now = r.optLong("now", System.currentTimeMillis());
        JSONObject hide = c.optJSONObject("hide"), nick = c.optJSONObject("nick");
        List<CarMapRenderer.Person> out = new ArrayList<>();
        long tnow = System.currentTimeMillis();
        Map<String, CarMapRenderer.Person> old = new HashMap<>();
        for (CarMapRenderer.Person q : map.people) old.put(q.uid, q);
        for (int i = 0; i < arr.length(); i++) {
            JSONObject u = arr.optJSONObject(i); if (u == null) continue;
            String id = u.optString("u");
            if (hide != null && hide.optBoolean(id, false)) continue;
            CarMapRenderer.Person p = new CarMapRenderer.Person();
            p.uid = id; p.me = u.optInt("me") == 1;
            p.name = nick != null && nick.has(id) ? nick.optString(id) : u.optString("n");
            p.lat = u.optDouble("lat"); p.lng = u.optDouble("lng");
            p.color = color(u.optString("c"), id);
            applyHonesty(p, u, now);
            CarMapRenderer.Person prev = old.get(id);
            if (p.me && myFix != null && tnow - myFix.fixAt < 15000) {
                if (prev != null) { p.lat = prev.lat; p.lng = prev.lng; }
                useLocal(p, tnow, prev != null);
            } else {
                long fx = u.optLong("fx", u.optLong("ts"));
                useFix(p, prev, fx, tnow - Math.max(0, now - fx), p.spd, tnow);
            }
            out.add(p);
        }
        map.people = out;
        // Trails and pins only come on the 30-second "extra" asks; keep the last ones in between.
        JSONObject tr = r.optJSONObject("trails");
        if (tr != null) {
            Map<String, double[][]> t = new HashMap<>();
            java.util.Iterator<String> it = tr.keys();
            while (it.hasNext()) {
                String id = it.next(); JSONArray a = tr.optJSONArray(id); if (a == null) continue;
                double[][] pts = new double[a.length()][];
                for (int i = 0; i < a.length(); i++) { JSONArray q = a.optJSONArray(i); pts[i] = new double[]{ q.optDouble(0), q.optDouble(1) }; }
                t.put(id, pts);
            }
            map.trails = t;
        }
        JSONArray pa = r.optJSONArray("pins");
        if (pa != null) {
            List<double[]> pl = new ArrayList<>(); List<String> pn = new ArrayList<>();
            for (int i = 0; i < pa.length(); i++) { JSONObject q = pa.optJSONObject(i); if (q == null) continue; pl.add(new double[]{ q.optDouble("lat"), q.optDouble("lng") }); pn.add(q.optString("n")); }
            map.pins = pl; map.pinNames = pn;
        }
        aimCamera();
        map.requestDraw();
    }

    private void aimCamera() {
        if (System.currentTimeMillis() < pausedUntil) return;
        List<CarMapRenderer.Person> ps = map.people;
        if (ps.isEmpty()) return;
        CarMapRenderer.Person me = null;
        for (CarMapRenderer.Person p : ps) if (p.me) me = p;
        List<double[]> pts = new ArrayList<>();
        if (mode == MODE_PICKS) {
            Set<String> picks = new HashSet<>();
            JSONObject pk = cfg().optJSONObject("picks");
            JSONArray a = pk != null ? pk.optJSONArray(crewKey) : null;
            if (a != null) for (int i = 0; i < a.length(); i++) picks.add(a.optString(i));
            for (CarMapRenderer.Person p : ps) if (picks.contains(p.uid)) pts.add(new double[]{ p.lat, p.lng });
            if (pts.isEmpty() && !warnedNoPicks) {
                warnedNoPicks = true;
                CarToast.makeText(getCarContext(), "No picks for this crew yet. Use Follow my picks on your phone", CarToast.LENGTH_LONG).show();
            }
        }
        if (pts.isEmpty()) {
            // Everyone, leaving out anyone more than 100 miles from you (or from the middle).
            double aLat, aLng;
            if (me != null) { aLat = me.lat; aLng = me.lng; }
            else {
                List<Double> la = new ArrayList<>(), ln = new ArrayList<>();
                for (CarMapRenderer.Person p : ps) { la.add(p.lat); ln.add(p.lng); }
                java.util.Collections.sort(la); java.util.Collections.sort(ln);
                aLat = la.get(la.size() / 2); aLng = ln.get(ln.size() / 2);
            }
            for (CarMapRenderer.Person p : ps) if (miles(aLat, aLng, p.lat, p.lng) <= 100) pts.add(new double[]{ p.lat, p.lng });
        }
        if (followUid != null) {
            CarMapRenderer.Person f = null;
            for (CarMapRenderer.Person p : ps) if (followUid.equals(p.uid)) f = p;
            if (f != null) {
                double z = !autoZoom ? manualZ : 15;
                float top = map.freeTop(), bot = map.freeBottom();
                map.aimAt(f.lat, f.lng, z, map.freeX(), top + (bot - top) * 0.5f);
                return;
            }
            followUid = null;   // they left the map (hidden, gone quiet) -- back to the normal view
        }
        if (follow && me != null) {
            // 1.5.15: Follow me is just you, close in (lower on screen with Heading up / 3D, to see
            // more ahead). AUTO zooms out a little as the truck speeds up.
            double z = !autoZoom ? manualZ : speedMph < 15 ? 15.5 : speedMph < 35 ? 14.5 : speedMph < 55 ? 14 : 13.5;
            float top = map.freeTop(), bot = map.freeBottom();
            map.aimAt(me.lat, me.lng, z, map.freeX(), top + (bot - top) * (orient == 2 ? 0.72f : headingUp ? 0.62f : 0.5f));
            return;
        }
        // Everyone / My picks: centred on the middle of the group, not on you.
        map.fit(pts, autoZoom ? Double.NaN : manualZ);
    }

    // ── helpers ──
    private static double miles(double a, double b, double c, double d) {
        double R = 3958.8, dLat = Math.toRadians(c - a), dLng = Math.toRadians(d - b);
        double x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(Math.toRadians(a)) * Math.cos(Math.toRadians(c)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
    }
    private static String ago(long ms) { return CarHonesty.ago(ms); }

    /** Fill honesty fields from a car-API person row. Missing optional fields never crash. */
    static void applyHonesty(CarMapRenderer.Person p, JSONObject u, long now) {
        CarHonesty.Sample s = new CarHonesty.Sample();
        s.now = now;
        s.ts = u.optLong("ts");
        s.fx = u.optLong("fx", s.ts);
        s.hb = u.optLong("hb");
        s.spd = u.optDouble("spd", 0);
        s.lat = p.lat; s.lng = p.lng;
        s.noGps = u.optBoolean("noGps") || u.optInt("noGps") == 1;
        s.hidden = u.optBoolean("hidden") || u.optInt("hidden") == 1;
        s.plat = u.optString("plat", "");
        s.dev = u.optString("dev", "");
        s.webPhone = "web".equals(s.plat) && "phone".equals(s.dev);
        if (u.has("batt") && !u.isNull("batt")) s.batt = u.optInt("batt");
        s.charging = u.optBoolean("chg") || u.optInt("chg") == 1;
        JSONObject oss = u.optJSONObject("oss");
        if (oss != null) {
            boolean ios = oss.has("iosVer") || oss.optString("iosVer", "").length() > 0;
            s.iosWhy = CarHonesty.iosWhy(ios, oss.optBoolean("locDenied"), oss.has("locServices") && !oss.optBoolean("locServices", true),
                oss.optBoolean("locWhenInUse") && !oss.optBoolean("locAlways", true),
                oss.optBoolean("bgRefreshDenied"), oss.optBoolean("lowPower"), oss.optInt("authDowns"));
        }
        CarHonesty.Presence pr = CarHonesty.of(s);
        p.tone = pr.tone; p.honesty = pr.label; p.status = pr.line;
        p.spd = s.spd; p.moving = pr.moving; p.stale = pr.lastSeen;
        p.ageMs = Math.max(0, now - (s.fx > 0 ? s.fx : s.ts));
        p.accM = u.optDouble("acc", 0);
        if (p.me && p.moving) p.status = Math.round(p.spd) + " mph";
    }
    private static final int[] PALETTE = { 0xFF1F6FEB, 0xFFD73A49, 0xFF2EA043, 0xFF8957E5, 0xFFDB6D28, 0xFF0F9D9A, 0xFFBF4B8A, 0xFF6E7781 };
    private static int color(String hex, String uid) {
        try { if (hex != null && hex.matches("#?[0-9a-fA-F]{6}")) return Color.parseColor(hex.startsWith("#") ? hex : "#" + hex); } catch (Exception e) {}
        return PALETTE[Math.abs(uid.hashCode()) % PALETTE.length];
    }
}
