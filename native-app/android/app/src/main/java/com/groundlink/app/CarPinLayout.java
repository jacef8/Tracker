package com.groundlink.app;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Nameplate placement for truck-map pins. Tries below, then above, then hides the
 * lower-priority plate so nearby pins stay readable instead of stacking into mush.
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
        List<Plate> order = new ArrayList<>(plates);
        Collections.sort(order, (a, b) -> Integer.compare(b.priority, a.priority));
        List<Box> taken = new ArrayList<>();
        List<Placed> out = new ArrayList<>();
        for (Plate p : order) {
            Box below = boxAt(p, false);
            Box above = boxAt(p, true);
            if (!hits(below, taken, pad)) {
                taken.add(below);
                out.add(new Placed(p.id, below, true, false));
            } else if (!hits(above, taken, pad)) {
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

    /** Camera padding so pins and nameplates stay inside Android Auto's stable area. */
    static float[] cameraPads(float density, float dockHeight, float railRoom, int stableTop, int stableBottom, int height) {
        float k = Math.max(1f, density);
        float padX = 52 * k + Math.max(0, railRoom);
        float padTop = Math.max(stableTop, 0) + 48 * k;
        float padBot = Math.max(0, height - stableBottom) + dockHeight + 28 * k;
        return new float[]{ padX, padTop, padBot };
    }
}
