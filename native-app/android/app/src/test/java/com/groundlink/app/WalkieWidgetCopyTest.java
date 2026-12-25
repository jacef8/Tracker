package com.groundlink.app;

import static org.junit.Assert.*;
import org.junit.Test;

public class WalkieWidgetCopyTest {
    @Test public void fallbacksWhenNoCrewIsSynced() {
        assertEquals("No crew yet", WalkieWidgetCopy.crewLabel(""));
        assertEquals("No crew yet", WalkieWidgetCopy.crewLabel(null));
        assertEquals(WalkieWidgetCopy.FALLBACK_NO_CREW,
            WalkieWidgetCopy.statusLabel("", "", false, false, 0));
    }

    @Test public void readyWhenCrewIsKnownButIdle() {
        assertEquals("Fordy Crew", WalkieWidgetCopy.crewLabel("Fordy Crew"));
        assertEquals(WalkieWidgetCopy.FALLBACK_READY,
            WalkieWidgetCopy.statusLabel("fordy", "", false, false, 0));
        assertEquals("READY", WalkieWidgetCopy.liveBadge(false, false));
    }

    @Test public void liveTalkingAndMissedTakePriority() {
        assertEquals("On air", WalkieWidgetCopy.statusLabel("fordy", "Ready to talk", true, true, 2));
        assertEquals("ON AIR", WalkieWidgetCopy.liveBadge(true, true));
        assertEquals("LIVE", WalkieWidgetCopy.liveBadge(true, false));
        assertEquals("Live · hold TALK", WalkieWidgetCopy.statusLabel("fordy", "", true, false, 0));
        assertEquals("2 missed transmissions", WalkieWidgetCopy.statusLabel("fordy", "", false, false, 2));
        assertEquals("Gary talked · 2m ago",
            WalkieWidgetCopy.statusLabel("fordy", "Gary talked · 2m ago", true, false, 0));
    }

    @Test public void compactAndNarrowBreakpoints() {
        assertTrue(WalkieWidgetCopy.compact(72));
        assertFalse(WalkieWidgetCopy.compact(110));
        assertTrue(WalkieWidgetCopy.narrow(180));
        assertFalse(WalkieWidgetCopy.narrow(250));
        assertTrue(WalkieWidgetCopy.validAction("talk"));
        assertTrue(WalkieWidgetCopy.validAction("history"));
        assertFalse(WalkieWidgetCopy.validAction("explode"));
    }
}
