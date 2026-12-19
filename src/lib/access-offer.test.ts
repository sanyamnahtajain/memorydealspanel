import { describe, expect, it } from "vitest";

import {
  defaultOfferMessage,
  fillOfferMessage,
  lastDayPhrase,
  messageProblem,
  offerClosesAt,
  offerPlan,
  parseOfferTab,
  percent,
} from "./access-offer";
import { cartLine, copyLine, shortIstDate, type AccessBoardEntry } from "./access-board";

const NOW = new Date("2026-12-19T05:00:00.000Z");
const cart = { valuePaise: 12_500_000, lines: 12, updatedAt: "2026-12-19T03:00:00.000Z" };

describe("offer dates and texts", () => {
  it("opened on the 19th for 7 days closes at the end of the 26th, India time", () => {
    expect(offerClosesAt(NOW, 7).toISOString()).toBe("2026-12-26T18:29:59.999Z");
    // Opened late at night (23:30 IST on the 19th) it is still the 19th.
    expect(shortIstDate(offerClosesAt(new Date("2026-12-19T18:00:00Z"), 7))).toBe("26 Dec");
  });

  it("the plan: 163 shops, 25 a day, 7 days each", () => {
    const p = offerPlan(163, 25, 7, NOW);
    expect([p.batches, shortIstDate(p.firstCloses), shortIstDate(p.lastOpens), shortIstDate(p.lastCloses)]).toEqual([7, "26 Dec", "25 Dec", "1 Jan"]);
    expect(offerPlan(3, 25, 7, NOW).batches).toBe(1);
    expect(parseOfferTab("junk")).toBe("today");
    expect(percent(13, 25)).toBe(52);
    expect(percent(0, 0)).toBe(0);
  });

});

describe("the WhatsApp message", () => {
  const facts = { minOrderPaise: 500_000, shopCode: "TMD-SEC8" };
  const shop = { contactName: "Ramesh", cart, expiresAt: offerClosesAt(NOW, 7).toISOString() };

  const text = defaultOfferMessage("PAST_BUYERS");

  it("fills in the shop's own name, last day and cart, and the live store settings", () => {
    const msg = fillOfferMessage(text, shop, facts, NOW);
    expect(msg).toMatch(/^Namaste Ramesh ji,\n/);
    expect(msg).toContain("wholesale prices 26 Dec tak phir se khol diye hain.");
    expect(msg).toContain("kam se kam ₹5,000 ka order lagaiye. Order karte hi aapko 30 din ka access aur mil jayega.");
    expect(msg).toContain("Aapke cart mein 12 products abhi bhi rakhe hain.");
    expect(msg).toContain("Shop code: TMD-SEC8");
    expect(msg).not.toMatch(/[{}]|discount/i);
  });

  it("leaves out what the shop or store doesn't have, without gaps", () => {
    const msg = fillOfferMessage(text, { ...shop, contactName: " ", cart: null }, { minOrderPaise: null, shopCode: null }, NOW);
    expect(msg).toMatch(/^Namaste ji,/);
    expect(msg).toContain("aur apna order lagaiye.");
    expect(msg).not.toMatch(/cart|Shop code|[{}]|\n{3}| {2}/);
  });

  it("thanks only shops that really ordered", () => {
    expect(text).toContain("order karne ke liye dhanyavaad");
    for (const a of ["NEVER_ORDERED", "EVERYONE"] as const) {
      expect(defaultOfferMessage(a)).not.toContain("dhanyavaad");
      expect(messageProblem(defaultOfferMessage(a))).toBeNull();
    }
  });

  it("points out the shop's last two days", () => {
    const end = offerClosesAt(NOW, 7);
    expect(lastDayPhrase(end, NOW)).toBe("26 Dec");
    expect(lastDayPhrase(end, new Date("2026-12-25T05:00:00Z"))).toBe("26 Dec (kal)");
    expect(lastDayPhrase(end, new Date("2026-12-26T18:00:00Z"))).toBe("26 Dec (aaj)"); // 23:30 IST
  });

  it("refuses a misspelt blank instead of sending it to customers", () => {
    expect(messageProblem(text)).toBeNull();
    expect(messageProblem("Namaste {name}, aapke prices {last-day} tak khule hain")).toBeNull();
    expect(messageProblem("Hello {naam}, prices are open")).toContain("{naam}");
    expect(messageProblem("  ")).toBe("Write the message first.");
    expect(messageProblem("x".repeat(1001))).toContain("1000");
  });
});

describe("cart line", () => {
  it("value, products and age; an untouched cart is marked old", () => {
    expect(cartLine(cart, NOW)).toBe("Cart ₹1.3 L · 12 products · 2h ago");
    expect(cartLine({ ...cart, lines: 1, updatedAt: "2026-10-12T03:00:00.000Z" }, NOW)).toBe("Cart ₹1.3 L · 1 product · old, 12 Oct");
    const e = { businessName: "Patel", city: "Dahod", expiresAt: null, cart } as AccessBoardEntry;
    expect(copyLine("tomorrow", e, 0)).toBe("1. Patel (Dahod) — cart ₹1.3 L");
  });
});
