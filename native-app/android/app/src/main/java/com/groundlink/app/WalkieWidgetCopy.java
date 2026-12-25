package com.groundlink.app;

/**
 * Glanceable walkie-talkie widget strings. Pure Java so unit tests can run
 * without Android, matching the truck-map helpers.
 */
final class WalkieWidgetCopy {
    private WalkieWidgetCopy() {}

    static final String FALLBACK_NO_CREW = "Open GroundLink to pick a crew";
    static final String FALLBACK_READY = "Ready to talk";
    static final String NO_CREW_NAME = "No crew yet";

    static String crewLabel(String crewName) {
        String n = crewName == null ? "" : crewName.trim();
        return n.isEmpty() ? NO_CREW_NAME : n;
    }

    static String statusLabel(String crewKey, String status, boolean live, boolean talking, int missed) {
        if (talking) return "On air";
        String s = status == null ? "" : status.trim();
        if (!s.isEmpty()) return s;
        boolean hasCrew = crewKey != null && !crewKey.trim().isEmpty();
        if (!hasCrew) return FALLBACK_NO_CREW;
        if (missed > 0) return missed == 1 ? "1 missed transmission" : missed + " missed transmissions";
        if (live) return "Live · hold TALK";
        return FALLBACK_READY;
    }

    static String liveBadge(boolean live, boolean talking) {
        if (talking) return "ON AIR";
        if (live) return "LIVE";
        return "READY";
    }

    static boolean hasCrew(String crewKey) {
        return crewKey != null && !crewKey.trim().isEmpty();
    }

    /** Compact 4×1 / short widgets hide the secondary row. */
    static boolean compact(int minHeightDp) {
        return minHeightDp > 0 && minHeightDp < 100;
    }

    static boolean narrow(int minWidthDp) {
        return minWidthDp > 0 && minWidthDp < 220;
    }

    static boolean validAction(String action) {
        return "talk".equals(action) || "history".equals(action)
            || "map".equals(action) || "crew".equals(action);
    }
}
