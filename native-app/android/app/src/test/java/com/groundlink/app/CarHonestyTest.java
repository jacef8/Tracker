package com.groundlink.app;

import static org.junit.Assert.*;
import org.junit.Test;

public class CarHonestyTest {
    private static CarHonesty.Sample base() {
        CarHonesty.Sample s = new CarHonesty.Sample();
        s.now = 1_000_000_000_000L;
        s.lat = 30.43; s.lng = -84.98;
        s.ts = s.fx = s.now - 30_000;
        s.spd = 0;
        return s;
    }

    @Test public void liveWhenFixIsFresh() {
        CarHonesty.Presence p = CarHonesty.of(base());
        assertEquals("live", p.tone);
        assertEquals("Live", p.label);
        assertTrue(p.live);
        assertFalse(p.moving);
    }

    @Test public void speedOnlyWhenLiveAndMoving() {
        CarHonesty.Sample s = base();
        s.spd = 42;
        CarHonesty.Presence p = CarHonesty.of(s);
        assertTrue(p.moving);
        assertEquals("42 mph", CarFormat.pinSpeed(p, s.spd));
        s.spd = 4;
        p = CarHonesty.of(s);
        assertFalse(p.moving);
        assertEquals("", CarFormat.pinSpeed(p, s.spd));
    }

    @Test public void parkedWhenHeardRecently() {
        CarHonesty.Sample s = base();
        s.fx = s.now - 20 * 60_000L;
        s.ts = s.now - 60_000L;
        s.hb = s.ts;
        CarHonesty.Presence p = CarHonesty.of(s);
        assertEquals("parked", p.tone);
        assertEquals("Parked", p.label);
        assertFalse(p.lastSeen);
    }

    @Test public void checkPhoneWhenMovingButSilent() {
        CarHonesty.Sample s = base();
        s.fx = s.ts = s.now - 10 * 60_000L;
        s.spd = 55;
        CarHonesty.Presence p = CarHonesty.of(s);
        assertEquals("check", p.tone);
        assertEquals("Check phone", p.label);
    }

    @Test public void lastSeenAfterParkedWindow() {
        CarHonesty.Sample s = base();
        s.fx = s.ts = s.now - 10 * 60 * 60_000L;
        CarHonesty.Presence p = CarHonesty.of(s);
        assertEquals("last", p.tone);
        assertEquals("Last seen", p.label);
        assertTrue(p.lastSeen);
    }

    @Test public void staleSpeedIsNeverShown() {
        CarHonesty.Sample s = base();
        s.fx = s.ts = s.now - 12 * 60_000L;
        s.spd = 64;
        CarHonesty.Presence p = CarHonesty.of(s);
        assertFalse(p.live);
        assertEquals("", CarFormat.pinSpeed(p, s.spd));
    }
}
