package com.groundlink.app;

import java.util.Locale;

/** Glanceable crew-row and pin strings for the truck screen. */
final class CarFormat {
    private CarFormat() {}

    static String distance(double miles) {
        if (!Double.isFinite(miles) || miles < 0) return "";
        if (miles < 0.2) return Math.round(miles * 5280) + " ft";
        if (miles < 10) return String.format(Locale.US, "%.1f mi", miles);
        return Math.round(miles) + " mi";
    }

    static String distanceAway(double miles) {
        String d = distance(miles);
        return d.isEmpty() ? "" : d + " away";
    }

    /** Pin nameplate subtitle: speed only while live and actually moving. */
    static String pinSpeed(CarHonesty.Presence p, double spd) {
        if (p == null || !p.moving) return "";
        return Math.round(spd) + " mph";
    }

    static String crewTitle(String name) {
        if (name == null) return "?";
        String t = name.trim();
        return t.isEmpty() ? "?" : t;
    }

    /**
     * One crew-list line: honesty status, optional speed, distance, recency.
     * Example: "Live · 42 mph · 1.2 mi" / "Parked · 0.4 mi · 12 min ago"
     */
    static String crewLine(CarHonesty.Presence p, double spd, Double miles, long ageMs) {
        StringBuilder sb = new StringBuilder();
        String label = p == null ? "Last seen" : p.label;
        sb.append(label);
        if (p != null && p.moving) sb.append(" · ").append(Math.round(spd)).append(" mph");
        if (miles != null) {
            String d = distance(miles);
            if (!d.isEmpty()) sb.append(" · ").append(d);
        }
        if (p != null && !p.live && ageMs > 0) sb.append(" · ").append(CarHonesty.ago(ageMs));
        else if (p != null && p.tone.equals("parked") && p.line != null && p.line.startsWith("Parked ")) {
            // Keep the parked duration glanceable without repeating the word.
            String rest = p.line.substring("Parked ".length());
            if (!rest.isEmpty()) sb.append(" · ").append(rest);
        }
        return sb.toString();
    }

    static String firstName(String n) {
        if (n == null || n.trim().isEmpty()) return "?";
        String t = n.trim();
        int sp = t.indexOf(' ');
        return sp > 0 ? t.substring(0, sp) : t;
    }

    static String initials(String n) {
        if (n == null || n.trim().isEmpty()) return "?";
        String t = n.trim();
        String[] parts = t.split("\\s+");
        if (parts.length == 1) return parts[0].substring(0, 1).toUpperCase(Locale.US);
        return (parts[0].substring(0, 1) + parts[parts.length - 1].substring(0, 1)).toUpperCase(Locale.US);
    }
}
