import { describe, expect, it } from "vitest";

import { dayKeyLabel, istDateKey } from "./DayStrip";
import { toggleQuickNote } from "@/components/admin/access/LogFollowUpSheet";

describe("DayStrip date keys (India calendar)", () => {
  it("uses the IST day, not the device's UTC day", () => {
    // 20:00 UTC on 18 Dec = 01:30 IST on 19 Dec.
    const late = new Date("2026-12-18T20:00:00.000Z");
    expect(istDateKey(late)).toBe("2026-12-19");
    expect(istDateKey(late, 1)).toBe("2026-12-20");
    expect(istDateKey(new Date("2026-12-31T10:00:00.000Z"), 1)).toBe("2027-01-01");
  });
  it("labels a key with weekday, day and month", () => {
    expect(dayKeyLabel("2026-12-19")).toBe("Sat 19 Dec");
    expect(dayKeyLabel("2027-01-01")).toBe("Fri 1 Jan");
  });
});

describe("quick notes", () => {
  it("adds and removes a chip's text, keeping what was typed", () => {
    expect(toggleQuickNote("", "Price is high")).toBe("Price is high");
    const two = toggleQuickNote("Call at 5pm", "Price is high");
    expect(two).toBe("Call at 5pm. Price is high");
    expect(toggleQuickNote(two, "Price is high")).toBe("Call at 5pm");
  });
});
