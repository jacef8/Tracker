package com.groundlink.app;

import static org.junit.Assert.*;
import org.junit.Test;

public class WalkieWidgetStoreTest {
    @Test public void parsesWidgetStateJson() {
        String json = "{\"crewKey\":\"fordy\",\"crewName\":\"Fordy Crew\",\"status\":\"Ready to talk\","
            + "\"lastTalk\":\"Gary · 2m ago\",\"live\":true,\"talking\":false,\"missed\":3}";
        assertEquals("fordy", WalkieWidgetStore.jsonString(json, "crewKey"));
        assertEquals("Fordy Crew", WalkieWidgetStore.jsonString(json, "crewName"));
        assertEquals("Ready to talk", WalkieWidgetStore.jsonString(json, "status"));
        assertEquals("Gary · 2m ago", WalkieWidgetStore.jsonString(json, "lastTalk"));
        assertTrue(WalkieWidgetStore.jsonBool(json, "live"));
        assertFalse(WalkieWidgetStore.jsonBool(json, "talking"));
        assertEquals(3, WalkieWidgetStore.jsonInt(json, "missed"));
    }

    @Test public void missingFieldsStayEmpty() {
        assertEquals("", WalkieWidgetStore.jsonString("{}", "crewKey"));
        assertFalse(WalkieWidgetStore.jsonBool("{}", "live"));
        assertEquals(0, WalkieWidgetStore.jsonInt("{}", "missed"));
    }

    @Test public void escapedQuotesSurvive() {
        String json = "{\"crewName\":\"Jay\\\"s Crew\"}";
        assertEquals("Jay\"s Crew", WalkieWidgetStore.jsonString(json, "crewName"));
    }
}
