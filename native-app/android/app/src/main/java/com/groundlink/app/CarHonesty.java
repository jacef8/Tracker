package com.groundlink.app;

/**
 * Truck-map presence, matching the phone's Live / Parked / Check phone / Last seen rules
 * as closely as the car API allows. Pure Java so unit tests can run without Android.
 */
final class CarHonesty {
    private CarHonesty() {}

    static final long LIVE_MS = 4 * 60 * 1000L;
    static final long HEARD_MS = 2 * 60 * 60 * 1000L;
    static final long PARKED_MAX_MS = 8 * 60 * 60 * 1000L;
    static final double MOVE_MPH = 8;
    static final double LOST_MOVE_MPH = 15;

    static final class Sample {
        long now, ts, fx, hb;
        double spd, lat, lng;
        boolean noGps, hidden, webPhone;
        Integer batt;
        boolean charging;
        String plat, dev, iosWhy;
    }

    static final class Presence {
        final String key, tone, label, line;
        final boolean live, moving, lastSeen;
        Presence(String key, String tone, String label, String line, boolean live, boolean moving, boolean lastSeen) {
            this.key = key; this.tone = tone; this.label = label; this.line = line;
            this.live = live; this.moving = moving; this.lastSeen = lastSeen;
        }
    }

    static Presence of(Sample s) {
        if (s == null) return last("Last seen", "Last seen");
        long now = s.now > 0 ? s.now : System.currentTimeMillis();
        long fix = s.fx > 0 ? s.fx : s.ts;
        long age = fix > 0 ? Math.max(0, now - fix) : Long.MAX_VALUE;
        boolean hasGps = isFinite(s.lat) && isFinite(s.lng) && (s.lat != 0 || s.lng != 0);
        boolean live = fix > 0 && age < LIVE_MS;
        boolean moving = live && s.spd >= MOVE_MPH;

        if (s.hidden) return last("Last seen", "Location sharing off");
        if (s.noGps && !hasGps) return last("Last seen", "No GPS");
        if (live) {
            String line = moving ? (Math.round(s.spd) + " mph") : "Live";
            return new Presence("live", "live", "Live", line, true, moving, false);
        }
        if (fix <= 0 || !hasGps) return last("Last seen", "Not sharing");

        if (s.webPhone) return check("Check phone", "Website only · " + ageStr(age));
        if (s.spd >= LOST_MOVE_MPH) return check("Check phone", "Signal lost · moving");
        String why = health(s);
        if (why != null && !why.isEmpty()) return check("Check phone", why);

        long contact = Math.max(s.hb, Math.max(s.ts, fix));
        long hbAge = contact > 0 ? Math.max(0, now - contact) : Long.MAX_VALUE;
        boolean heard = hbAge < HEARD_MS;
        if (heard) {
            String line = "Parked " + ageStr(age);
            if (age - hbAge > 60000) line += " · checked in " + ageStr(hbAge);
            return new Presence("parked", "parked", "Parked", line, false, false, false);
        }
        if (s.hb > 0) return check("Check phone", "No signal for " + ageStr(hbAge));
        if (age < PARKED_MAX_MS) {
            return new Presence("parked", "parked", "Parked", "Parked " + ageStr(age), false, false, false);
        }
        return last("Last seen", "Last seen " + ageStr(age));
    }

    static String health(Sample s) {
        if (s.iosWhy != null && !s.iosWhy.isEmpty()) return s.iosWhy;
        if (s.batt != null && s.batt <= 10 && !s.charging) {
            return "Battery was at " + s.batt + "% and not charging";
        }
        return "";
    }

    static String iosWhy(boolean ios, boolean locDenied, boolean locServicesOff, boolean whenInUse,
                         boolean bgRefreshDenied, boolean lowPower, int authDowns) {
        if (!ios) return "";
        if (locDenied || locServicesOff) return "Location is turned off";
        if (whenInUse) return "Location is set to While Using";
        if (bgRefreshDenied) return "Background App Refresh is off";
        if (lowPower) return "Low Power Mode is on";
        if (authDowns > 0) return "Lost location permission";
        return "";
    }

    static String ageStr(long ms) {
        if (ms < 90000) return Math.max(1, Math.round(ms / 1000.0)) + "s";
        if (ms < 5400000) return Math.round(ms / 60000.0) + "m";
        if (ms < 172800000) return Math.round(ms / 3600000.0) + "h";
        return String.format(java.util.Locale.US, "%.1fd", ms / 86400000.0);
    }

    static String ago(long ms) {
        long m = Math.max(1, ms / 60000L);
        if (ms < 90000) return "just now";
        if (m < 60) return m + " min ago";
        long h = m / 60;
        if (h < 24) return h + (h == 1 ? " hour ago" : " hours ago");
        long d = h / 24;
        return d + (d == 1 ? " day ago" : " days ago");
    }

    private static Presence check(String label, String line) {
        return new Presence("check", "check", label, line, false, false, false);
    }
    private static Presence last(String label, String line) {
        return new Presence("last", "last", label, line, false, false, true);
    }
    private static boolean isFinite(double v) { return !Double.isNaN(v) && !Double.isInfinite(v); }
}
