import { describe, expect, it } from "vitest";

import { accessSlice, compactRupees, copyableList, reminderMessage, type AccessBoardEntry } from "./access-board";

// 18 Dec 2026, 14:00 IST.
const NOW = new Date("2026-12-18T08:30:00.000Z");
const ist = (iso: string) => new Date(`${iso}+05:30`);

const entry = (over: Partial<AccessBoardEntry>): AccessBoardEntry => ({
  customerId: "c1",
  businessName: "Patel Mobile",
  contactName: "Ramesh",
  city: "Dahod",
  phone: "9876543210",
  expiresAt: null,
  lastOrderAt: null,
  orders30: 0,
  ...over,
});

describe("accessSlice — IST calendar days", () => {
  it("buckets today / tomorrow / this week / lapsed", () => {
    expect(accessSlice(ist("2026-12-18T23:00:00"), NOW)).toBe("today");
    expect(accessSlice(ist("2026-12-19T00:30:00"), NOW)).toBe("tomorrow");
    expect(accessSlice(ist("2026-12-19T23:59:00"), NOW)).toBe("tomorrow");
    expect(accessSlice(ist("2026-12-25T10:00:00"), NOW)).toBe("week");
    expect(accessSlice(ist("2026-12-26T10:00:00"), NOW)).toBeNull();
    // Ended earlier today → lapsed, not "today".
    expect(accessSlice(ist("2026-12-18T09:00:00"), NOW)).toBe("lapsed");
    expect(accessSlice(ist("2026-12-11T10:00:00"), NOW)).toBe("lapsed");
    expect(accessSlice(ist("2026-12-10T10:00:00"), NOW)).toBeNull();
    expect(accessSlice(null, NOW)).toBeNull();
  });
});

describe("reminderMessage", () => {
  it("ending tomorrow: names the day and the 30-day auto-renew on order", () => {
    const msg = reminderMessage(entry({ expiresAt: ist("2026-12-19T12:00:00").toISOString() }), NOW);
    expect(msg).toContain("Namaste Ramesh ji");
    expect(msg).toContain("kal (19 Dec) khatam ho raha hai");
    expect(msg).toContain("access 30 din aur badh jaata hai");
    expect(msg).toContain("https://thememorydeals.com");
  });

  it("lapsed: points to the renew page", () => {
    const msg = reminderMessage(entry({ expiresAt: ist("2026-12-15T12:00:00").toISOString() }), NOW);
    expect(msg).toContain("15 Dec ko khatam ho gaya");
    expect(msg).toContain("/account/renew");
  });
});

describe("copyableList", () => {
  it("titles the list with the date and numbers each shop with its city", () => {
    const text = copyableList(
      "tomorrow",
      [entry({ businessName: "Patel Mobile" }), entry({ customerId: "c2", businessName: "Kripal", city: null })],
      NOW,
    );
    expect(text).toBe("Kal (19 Dec) access khatam — 2 dukaan:\n1. Patel Mobile (Dahod)\n2. Kripal");
  });

  it("week/active lists carry each shop's end date", () => {
    const text = copyableList("week", [entry({ expiresAt: ist("2026-12-22T10:00:00").toISOString() })], NOW);
    expect(text).toContain("1. Patel Mobile (Dahod) — 22 Dec");
  });
});

describe("win-back list", () => {
  it("shows past business, order count and when access ended", () => {
    const text = copyableList(
      "winback",
      [
        entry({ businessName: "Sharda Telecom", city: "Patna", ordersTotal: 1, valueTotalPaise: 14_000_000, expiresAt: ist("2026-11-22T10:00:00").toISOString() }),
        entry({ customerId: "c2", businessName: "Coverzone", city: null, ordersTotal: 3, valueTotalPaise: 4_500_000, expiresAt: ist("2026-12-08T10:00:00").toISOString() }),
      ],
      NOW,
    );
    expect(text).toBe(
      "Pehle order kiya, ab access khatam — wapas laao — 2 dukaan:\n1. Sharda Telecom (Patna) — ₹1.4 L, 1 order, khatam 22 Nov\n2. Coverzone — ₹45k, 3 orders, khatam 8 Dec",
    );
  });

  it("compactRupees reads like a shopkeeper would say it", () => {
    expect(compactRupees(80_000)).toBe("₹800");
    expect(compactRupees(4_560_000)).toBe("₹46k");
    expect(compactRupees(10_000_000)).toBe("₹1 L");
    expect(compactRupees(12_500_000)).toBe("₹1.3 L");
    expect(compactRupees(250_000_000)).toBe("₹25 L");
  });
});
