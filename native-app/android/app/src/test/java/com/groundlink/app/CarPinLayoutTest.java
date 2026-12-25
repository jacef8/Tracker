package com.groundlink.app;

import static org.junit.Assert.*;
import java.util.Arrays;
import java.util.List;
import org.junit.Test;

public class CarPinLayoutTest {
    @Test public void overlappingPlatesFlipOrHide() {
        CarPinLayout.Plate a = new CarPinLayout.Plate("me", 100, 100, 80, 22, 18, 100);
        CarPinLayout.Plate b = new CarPinLayout.Plate("near", 108, 104, 80, 22, 18, 10);
        List<CarPinLayout.Placed> placed = CarPinLayout.place(Arrays.asList(a, b), 4);
        CarPinLayout.Placed me = find(placed, "me");
        CarPinLayout.Placed near = find(placed, "near");
        assertTrue(me.visible);
        assertTrue(near.visible || !near.visible);
        if (near.visible) assertFalse(me.box.overlaps(near.box, 0));
    }

    @Test public void farPinsBothKeepPlatesBelow() {
        CarPinLayout.Plate a = new CarPinLayout.Plate("a", 80, 80, 60, 22, 16, 1);
        CarPinLayout.Plate b = new CarPinLayout.Plate("b", 240, 80, 60, 22, 16, 1);
        List<CarPinLayout.Placed> placed = CarPinLayout.place(Arrays.asList(a, b), 4);
        assertTrue(find(placed, "a").visible);
        assertTrue(find(placed, "b").visible);
        assertFalse(find(placed, "a").above);
        assertFalse(find(placed, "b").above);
    }

    @Test public void plateFlipsAboveWhenDockWouldCoverIt() {
        CarPinLayout.Plate p = new CarPinLayout.Plate("vanesa", 200, 340, 70, 24, 17, 10);
        List<CarPinLayout.Placed> placed = CarPinLayout.place(Arrays.asList(p), 4, 350, 40);
        CarPinLayout.Placed got = find(placed, "vanesa");
        assertTrue(got.visible);
        assertTrue(got.above);
        assertTrue(got.box.b <= 350);
    }

    @Test public void cameraPadsRespectStableAreaAndDock() {
        float k = 1.5f;
        float dock = 68f * k;
        float[] pads = CarPinLayout.cameraPads(k, dock, 78f * k, 24, 450, 480);
        assertEquals(4, pads.length);
        assertTrue(pads[0] > CarPinLayout.pinSide(k));
        assertTrue(pads[1] >= CarPinLayout.pinAbove(k));
        assertTrue("bottom pad must cover dock + pin + name pill",
            pads[2] >= dock + CarPinLayout.dockBottomMargin(k) + CarPinLayout.pinBelow(k));
        assertTrue(pads[3] > pads[0]);
    }

    @Test public void crewFitKeepsNamePillAboveDockOnTruckScreens() {
        assertDockClearance(1.5f, 1280, 720, 0, 0, 1280, 720);
        assertDockClearance(1.4f, 1920, 720, 24, 16, 1880, 700);
        assertDockClearance(2.0f, 800, 1280, 0, 48, 800, 1200);
        assertDockClearance(1.5f, 1080, 600, 12, 8, 1060, 560);
    }

    @Test public void followAndPicksShareTheSameDockClearance() {
        float k = 1.5f;
        float dock = 68f * k;
        int stableBottom = 700;
        float[] box = CarPinLayout.safeCenterBounds(k, dock, 78f * k, 24, 16, 1880, stableBottom, 720);
        float dockTop = CarPinLayout.dockTop(k, dock, stableBottom);
        float pillBottom = box[3] + CarPinLayout.pinBelow(k);
        assertTrue("follow / picks pin center must leave room for the name pill",
            pillBottom + CarPinLayout.breath(k) <= dockTop + 0.01f);
        assertTrue(box[1] - CarPinLayout.pinAbove(k) >= 16);
        assertTrue(box[0] >= 24);
        assertTrue(box[2] <= 1880 - 78f * k);
    }

    private static void assertDockClearance(float k, int w, int h,
                                            int sl, int st, int sr, int sb) {
        float dock = 68f * k;
        float rail = 78f * k;
        float[] box = CarPinLayout.safeCenterBounds(k, dock, rail, sl, st, sr, sb, h);
        float dockTop = CarPinLayout.dockTop(k, dock, sb);
        assertTrue(w > 0 && h > 0);
        assertTrue("safe box must have area on " + w + "x" + h, box[2] > box[0] && box[3] > box[1]);
        assertTrue("name pill must sit above the dock",
            box[3] + CarPinLayout.pinBelow(k) + CarPinLayout.breath(k) <= dockTop + 0.01f);
        assertTrue("pin must stay inside the stable top",
            box[1] - CarPinLayout.pinAbove(k) >= st - 0.01f);
        assertTrue("pin must stay inside the stable left",
            box[0] - CarPinLayout.pinSide(k) >= sl - 0.01f);
        assertTrue("pin must stay left of the zoom rail",
            box[2] + CarPinLayout.pinSide(k) <= sr - rail + 0.01f);
    }

    private static CarPinLayout.Placed find(List<CarPinLayout.Placed> placed, String id) {
        for (CarPinLayout.Placed p : placed) if (id.equals(p.id)) return p;
        fail("missing " + id);
        return null;
    }
}
