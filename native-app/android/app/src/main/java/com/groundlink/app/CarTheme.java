package com.groundlink.app;

/**
 * GroundLink Android Auto colours (Build 1117–1118). Opaque charcoal chrome, honesty
 * rings reserved for status, moss used only as the selected-control accent.
 */
final class CarTheme {
    private CarTheme() {}

    static final int E0 = 0xFF0C1113;
    static final int E1 = 0xFF141B1E;
    static final int E2 = 0xFF182024;
    static final int E3 = 0xFF1D262A;
    static final int LINE = 0xFF2D3A3F;
    static final int INK = 0xFFFFFFFF;
    static final int INK2 = 0xDBFFFFFF;
    static final int INK3 = 0xB3FFFFFF;
    static final int MUTED = 0xFFA9B4BF;

    static final int LIVE = 0xFF00E676;
    static final int PARKED = 0xFF2EC4B6;
    static final int CHECK = 0xFFE0A05A;
    static final int LAST = 0xFFA9B4BF;

    static final int ACCENT = 0xFFA8D66A;
    static final int ON_ACCENT = 0xFF0C1113;
    static final int HALO = 0xE60C1113;
    static final int PILL = 0xF2141B1E;
    static final int MAP_DAY = 0xFF1A2420;
    static final int MAP_NIGHT = 0xFF0C1113;
    static final int TRAIL_CASE = 0xCC0C1113;
    static final int ROAD = 0xFFFF9F43;
    static final int PIN = 0xFFE0A05A;

    static int toneColor(String tone) {
        if ("live".equals(tone)) return LIVE;
        if ("parked".equals(tone)) return PARKED;
        if ("check".equals(tone)) return CHECK;
        return LAST;
    }
}
