package com.groundlink.app;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Nameplate placement for truck-map pins. Tries below, then above, then hides the
 * lower-priority plate so nearby pins stay readable instead of stacking into mush.
 *
 * Also owns the camera padding that keeps every pin and its name pill inside the
 * open map: above the Me | Crew | Picks dock, clear of the zoom rail, and inside
 * Android Auto's stable area.
 */
final class CarPinLayout {
    private CarPinLayout() {}

    static final class Box {
        float l, t, r, b;
        Box(float l, float t, float r, float b) { this.l = l; this.t = t; this.r = r; this.b = b; }
        boolean overlaps(Box o, float pad) {
            return l < o.r + pad && r > o.l - pad && t < o.b + pad && b > o.t - pad;
        }
        Box shift(float dx, float dy) { return new Box(l + dx, t + dy, r + dx, b + dy); }
    }

    static final class Plate {
        final String id;
        final float x, y, w, h, markerR;
        final int priority; // higher wins
        Plate(String id, float x, float y, float w, float h, float markerR, int priority) {
            this.id = id; this.x = x; this.y = y; this.w = w; this.h = h;
            this.markerR = markerR; this.priority = priority;
        }
    }

    static final class Placed {
        final String id;
        final Box box;
        final boolean visible;
        final boolean above;
        Placed(String id, Box box, boolean visible, boolean above) {
            this.id = id; this.box = box; this.visible = visible; this.above = above;
        }
    }

    static List<Placed> place(List<Plate> plates, float pad) {
        return place(plates, pad, Float.POSITIVE_INFINITY, Float.NEGATIVE_INFINITY);
    }

    /** Place plates, flipping a pill above the pin when the below slot would cross {@code maxBottom}. */
    static List<Placed> place(List<Plate> plates, float pad, float maxBottom, float minTop) {
        List<Plate> order = new ArrayList<>(plates);
        Collections.sort(order, (a, b) -> Integer.compare(b.priority, a.priority));
        List<Box> taken = new ArrayList<>();
        List<Placed> out = new ArrayList<>();
        for (Plate p : order) {
            Box below = boxAt(p, false);
            Box above = boxAt(p, true);
            boolean belowFits = below.b <= maxBottom && !hits(below, taken, pad);
            boolean aboveFits = above.t >= minTop && !hits(above, taken, pad);
            if (belowFits) {
                taken.add(below);
                out.add(new Placed(p.id, below, true, false));
            } else if (aboveFits) {
                taken.add(above);
                out.add(new Placed(p.id, above, true, true));
            } else {
                out.add(new Placed(p.id, below, false, false));
            }
        }
        return out;
    }

    static Box boxAt(Plate p, boolean above) {
        float gap = 5;
        float top = above ? p.y - p.markerR - gap - p.h : p.y + p.markerR + gap;
        return new Box(p.x - p.w / 2, top, p.x + p.w / 2, top + p.h);
    }

    private static boolean hits(Box b, List<Box> taken, float pad) {
        for (Box t : taken) if (b.overlaps(t, pad)) return true;
        return false;
    }

    static float density(float d) { return Math.max(1f, d); }

    /** Gap under the dock, matching CarMapRenderer.dockTop(). */
    static float dockBottomMargin(float density) { return 8f * density(density); }

    /** Extra air between a name pill and the dock / chrome. */
    static float breath(float density) { return 18f * density(density); }

    /**
     * How far a pin paints below its center: your larger marker, halo, gap, and the
     * 24 dp name pill. This is the piece the old 28 dp pad left out.
     */
    static float pinBelow(float density) {
        float k = density(density);
        return (22f + 3.4f + 5f + 24f) * k;
    }

    /** How far a pin paints above its center: flipped pill, or heading arrow on the halo. */
    static float pinAbove(float density) {
        float k = density(density);
        float flipped = (22f + 5f + 24f) * k;
        float arrow = (22f + 3.4f + 14f) * k;
        return Math.max(flipped, arrow);
    }

    /** Half-width of a pin plus a typical name pill, so side chrome does not clip the label. */
    static float pinSide(float density) {
        float k = density(density);
        return (22f + 52f) * k;
    }

    /**
     * Camera padding inside Android Auto's stable area.
     * Returns {padLeft, padTop, padBottom, padRight} measured from the stable edges,
     * not from the raw surface. The bottom pad covers the dock, the dock's own
     * margin, the pin, the name pill, and breathing room.
     */
    static float[] cameraPads(float density, float dockHeight, float railRoom, int stableTop, int stableBottom, int height) {
        float air = breath(density);
        float padLeft = pinSide(density) + air;
        float padRight = padLeft + Math.max(0, railRoom);
        float padTop = pinAbove(density) + air;
        float padBot = dockBottomMargin(density) + Math.max(0, dockHeight) + pinBelow(density) + air;
        return new float[]{ padLeft, padTop, padBot, padRight };
    }

    /**
     * Pin-center box: a pin placed on this rectangle still has its marker and name
     * pill fully above the dock and inside the stable area.
     */
    static float[] safeCenterBounds(float density, float dockHeight, float railRoom,
                                    int stableLeft, int stableTop, int stableRight, int stableBottom, int height) {
        float[] pads = cameraPads(density, dockHeight, railRoom, stableTop, stableBottom, height);
        return new float[]{
            stableLeft + pads[0],
            stableTop + pads[1],
            stableRight - pads[3],
            stableBottom - pads[2]
        };
    }

    /** Top edge of the Me | Crew | Picks dock. */
    static float dockTop(float density, float dockHeight, int stableBottom) {
        return stableBottom - dockBottomMargin(density) - Math.max(0, dockHeight);
    }
}
