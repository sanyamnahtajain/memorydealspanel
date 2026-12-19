import { describe, expect, it } from "vitest";

import {
  agoLabel,
  compactRupees,
  copyableList,
  followUpLine,
  istDayStart,
  parseAccessView,
  parseContactFilter,
  reminderMessage,
  viewWindow,
  type AccessBoardEntry,
} from "./access-board";
import { followUpSchema, parseNextDate } from "./access-board-input";

// 18 Dec 2026, 14:00 IST.
const NOW = new Date("2026-12-18T08:30:00.000Z");
const ist = (iso: string) => new Date(`${iso}+05:30`);

const entry = (over: Partial<AccessBoardEntry> = {}): AccessBoardEntry => ({
  customerId: "c1",
  businessName: "Patel Mobile",
  contactName: "Ramesh",
  city: "Dahod",
  phone: "9876543210",
  expiresAt: null,
  ordersTotal: 0,
  orders30: 0,
  valueTotalPaise: 0,
  lastOrderAt: null,
  cart: null,
  renewalRequested: false,
  lastFollowUp: null,
  followUpCount: 0,
  nextFollowUpAt: null,
  ...over,
});

describe("IST windows", () => {
  it("day starts are IST midnights", () => {
    expect(istDayStart(NOW).toISOString()).toBe("2026-12-17T18:30:00.000Z");
    expect(istDayStart(NOW, 1).toISOString()).toBe("2026-12-18T18:30:00.000Z");
    // 23:30 IST is still the same IST day.
    expect(istDayStart(ist("2026-12-18T23:30:00")).toISOString()).toBe("2026-12-17T18:30:00.000Z");
  });

  it("each view is a contiguous, non-overlapping window", () => {
    const today = viewWindow("today", NOW);
    const tomorrow = viewWindow("tomorrow", NOW);
    const week = viewWindow("week", NOW);
    expect(today.to?.toISOString()).toBe(tomorrow.from?.toISOString());
    expect(tomorrow.to?.toISOString()).toBe(week.from?.toISOString());
    expect(week.to?.toISOString()).toBe(istDayStart(NOW, 8).toISOString());
    expect(viewWindow("lapsed", NOW).to?.getTime()).toBe(NOW.getTime());
    expect(viewWindow("active", NOW)).toMatchObject({ includeNever: true, to: null });
    expect(viewWindow("winback", NOW)).toMatchObject({ from: null, includeNever: false });
  });

  it("unknown URL values fall back safely", () => {
    expect(parseAccessView("nope")).toBe("tomorrow");
    expect(parseAccessView("winback")).toBe("winback");
    expect(parseContactFilter("x")).toBe("all");
  });
});

describe("reminderMessage — plain English", () => {
  it("ending tomorrow: names the day and the order-renews-access rule", () => {
    const msg = reminderMessage(entry({ expiresAt: ist("2026-12-19T12:00:00").toISOString() }), NOW);
    expect(msg).toBe(
      "Hello Ramesh,\nYour wholesale price access on The Memory Deals ends tomorrow (19 Dec).\nPlace an order before then and your access is extended by 30 days automatically.\nhttps://thememorydeals.com",
    );
  });

  it("ending later today / on a date", () => {
    expect(reminderMessage(entry({ expiresAt: ist("2026-12-18T22:00:00").toISOString() }), NOW)).toContain("ends today.");
    expect(reminderMessage(entry({ expiresAt: ist("2026-12-23T10:00:00").toISOString() }), NOW)).toContain("ends on 23 Dec.");
  });

  it("ended: the renew link; never-expiring: a new-stock nudge; blank name stays polite", () => {
    const ended = reminderMessage(entry({ expiresAt: ist("2026-12-15T12:00:00").toISOString() }), NOW);
    expect(ended).toContain("ended on 15 Dec.");
    expect(ended).toContain("https://thememorydeals.com/account/renew");
    expect(reminderMessage(entry(), NOW)).toContain("New stock is live");
    expect(reminderMessage(entry({ contactName: "  " }), NOW)).toMatch(/^Hello there,/);
  });
});

describe("copyableList", () => {
  it("tomorrow: dated title, one numbered line per shop", () => {
    const text = copyableList(
      "tomorrow",
      [entry(), entry({ customerId: "c2", businessName: "Kripal", city: null })],
      2,
      NOW,
    );
    expect(text).toBe("Access ends tomorrow (19 Dec) — 2 shops:\n1. Patel Mobile (Dahod)\n2. Kripal");
  });

  it("win back: past value, orders, end date; says how many were left out", () => {
    const text = copyableList(
      "winback",
      [entry({ ordersTotal: 1, valueTotalPaise: 14_000_000, expiresAt: ist("2026-11-22T10:00:00").toISOString() })],
      3,
      NOW,
    );
    expect(text).toBe("Past buyers whose access ended — 3 shops:\n1. Patel Mobile (Dahod) — ₹1.4 L, 1 order, ended 22 Nov\n…and 2 more");
  });

  it("follow-ups due: carries the last outcome", () => {
    const text = copyableList(
      "due",
      [entry({ lastFollowUp: { channel: "CALL", outcome: "CALL_BACK", adminName: "Raj", note: null, at: NOW.toISOString(), nextAt: null } })],
      1,
      NOW,
    );
    expect(text).toContain("1. Patel Mobile (Dahod) — call back later");
  });
});

describe("labels", () => {
  it("compactRupees", () => {
    expect(compactRupees(80_000)).toBe("₹800");
    expect(compactRupees(4_560_000)).toBe("₹46k");
    expect(compactRupees(10_000_000)).toBe("₹1 L");
    expect(compactRupees(250_000_000)).toBe("₹25 L");
  });

  it("agoLabel and followUpLine", () => {
    expect(agoLabel(new Date(NOW.getTime() - 30_000).toISOString(), NOW)).toBe("just now");
    expect(agoLabel(new Date(NOW.getTime() - 5 * 60_000).toISOString(), NOW)).toBe("5m ago");
    expect(agoLabel(new Date(NOW.getTime() - 3 * 3_600_000).toISOString(), NOW)).toBe("3h ago");
    expect(agoLabel(ist("2026-12-17T20:00:00").toISOString(), NOW)).toBe("yesterday");
    expect(agoLabel(ist("2026-12-10T20:00:00").toISOString(), NOW)).toBe("10 Dec");
    expect(
      followUpLine(
        { channel: "CALL", outcome: "NO_ANSWER", adminName: "Raj", note: null, at: new Date(NOW.getTime() - 2 * 3_600_000).toISOString(), nextAt: ist("2026-12-20T10:00:00").toISOString() },
        NOW,
      ),
    ).toBe("Call by Raj · 2h ago · No answer · next 20 Dec");
    expect(
      followUpLine({ channel: "WHATSAPP", outcome: "MESSAGED", adminName: "Neeraj", note: null, at: NOW.toISOString(), nextAt: null }, NOW),
    ).toBe("WhatsApp by Neeraj · just now");
    expect(
      followUpLine({ channel: "CALL", outcome: "CALL_BACK", adminName: "Raj", note: null, at: NOW.toISOString(), nextAt: ist("2026-12-19T10:00:00").toISOString() }, NOW),
    ).toBe("Call by Raj · just now · Call back later · next tomorrow");
  });
});

describe("follow-up input rules", () => {
  const id = "a".repeat(24);
  const ok = (v: Record<string, unknown>) => followUpSchema.safeParse({ customerId: id, ...v }).success;

  it("each channel takes only its own outcomes", () => {
    expect(ok({ channel: "WHATSAPP", outcome: "MESSAGED" })).toBe(true);
    expect(ok({ channel: "WHATSAPP", outcome: "WILL_ORDER" })).toBe(false);
    expect(ok({ channel: "CALL", outcome: "WILL_ORDER" })).toBe(true);
    expect(ok({ channel: "CALL", outcome: "MESSAGED" })).toBe(false);
    expect(ok({ channel: "NOTE", outcome: "OTHER", note: "Visited the shop" })).toBe(true);
    expect(ok({ channel: "NOTE", outcome: "OTHER", note: " " })).toBe(false);
  });

  it("call back needs a date", () => {
    expect(ok({ channel: "CALL", outcome: "CALL_BACK" })).toBe(false);
    expect(ok({ channel: "CALL", outcome: "CALL_BACK", nextDate: "2026-12-20" })).toBe(true);
    expect(ok({ channel: "CALL", outcome: "NO_ANSWER", note: "x".repeat(501) })).toBe(false);
  });

  it("next date: an IST day from today to 90 days out, at 10:00 IST", () => {
    expect(parseNextDate("2026-12-18", NOW).toISOString()).toBe("2026-12-18T04:30:00.000Z");
    expect(parseNextDate("2027-03-18", NOW).toISOString()).toBe("2027-03-18T04:30:00.000Z");
    expect(() => parseNextDate("2026-12-17", NOW)).toThrow("past");
    expect(() => parseNextDate("2027-03-19", NOW)).toThrow("90 days");
    expect(() => parseNextDate("2026-02-30", NOW)).toThrow("valid date");
  });
});
