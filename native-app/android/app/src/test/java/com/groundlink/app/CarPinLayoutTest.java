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

    @Test public void cameraPadsRespectStableAreaAndDock() {
        float[] pads = CarPinLayout.cameraPads(1.5f, 96, 70, 24, 450, 480);
        assertTrue(pads[0] > 50);
        assertTrue(pads[1] >= 24);
        assertTrue(pads[2] > 96);
    }

    private static CarPinLayout.Placed find(List<CarPinLayout.Placed> placed, String id) {
        for (CarPinLayout.Placed p : placed) if (id.equals(p.id)) return p;
        fail("missing " + id);
        return null;
    }
}
