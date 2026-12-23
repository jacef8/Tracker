package com.groundlink.app;

import static org.junit.Assert.*;
import org.junit.Test;

public class CarFormatTest {
    @Test public void distancesStayGlanceable() {
        assertEquals("528 ft", CarFormat.distance(0.1));
        assertEquals("1.2 mi", CarFormat.distance(1.24));
        assertEquals("12 mi", CarFormat.distance(12.4));
    }

    @Test public void crewLineIncludesHonestyDistanceAndAge() {
        CarHonesty.Presence live = new CarHonesty.Presence("live", "live", "Live", "42 mph", true, true, false);
        assertEquals("Live · 42 mph · 1.2 mi", CarFormat.crewLine(live, 42, 1.24, 20_000));

        CarHonesty.Presence parked = new CarHonesty.Presence("parked", "parked", "Parked", "Parked 12m", false, false, false);
        String line = CarFormat.crewLine(parked, 0, 0.4, 12 * 60_000L);
        assertTrue(line.startsWith("Parked"));
        assertTrue(line.contains("0.4 mi"));
        assertTrue(line.contains("12 min ago"));
    }

    @Test public void initialsAndFirstName() {
        assertEquals("JF", CarFormat.initials("Jace Ford"));
        assertEquals("G", CarFormat.initials("Gary"));
        assertEquals("Gary", CarFormat.firstName("Gary Smith"));
    }
}
