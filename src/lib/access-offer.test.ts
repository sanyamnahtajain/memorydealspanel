import { describe, expect, it } from "vitest";

import { daysToMessage, offerEndsAt, offerGroupMessage, offerMessage, offerTill, parseOfferTab, percent } from "./access-offer";
import { cartLine, copyLine, shortIstDate, type AccessBoardEntry } from "./access-board";

const NOW = new Date("2026-12-19T05:00:00.000Z");
const cart = { valuePaise: 12_500_000, lines: 12, updatedAt: "2026-12-19T03:00:00.000Z" };

describe("offer dates and texts", () => {
  it("the last day is included in full, in India time", () => {
    expect(offerEndsAt("2026-12-26").toISOString()).toBe("2026-12-26T18:29:59.999Z");
    expect(shortIstDate(offerEndsAt("2026-12-26"))).toBe("26 Dec");
  });

  it("pace", () => {
    expect(daysToMessage(163, 25)).toBe(7);
    expect(daysToMessage(0, 25)).toBe(0);
    expect(parseOfferTab("junk")).toBe("today");
    expect(percent(13, 25)).toBe(52);
    expect(percent(0, 0)).toBe(0);
  });

  it("the WhatsApp message names the offer, the date and the cart, and promises no discount", () => {
    const offer = { name: "Christmas offer", endsAt: offerEndsAt("2026-12-26").toISOString() };
    const msg = offerMessage(offer, { contactName: "Ramesh", cart }, NOW);
    expect(msg).toContain("Hello Ramesh,");
    expect(msg).toContain("Christmas offer: your wholesale prices on The Memory Deals are open again till 26 Dec.");
    expect(msg).toContain("12 products waiting in your cart");
    expect(msg).toContain("30 more days");
    expect(msg).not.toMatch(/discount|% off/i);
    expect(offerMessage(offer, { contactName: " ", cart: null }, NOW)).not.toContain("cart");
  });
});

describe("as the end comes close", () => {
  const end = offerEndsAt("2026-12-26");
  it("the texts say so on the last two days", () => {
    expect(offerTill(end, NOW)).toBe("till 26 Dec");
    expect(offerTill(end, new Date("2026-12-25T05:00:00Z"))).toBe("only till tomorrow (26 Dec)");
    expect(offerTill(end, new Date("2026-12-26T18:00:00Z"))).toBe("only till tonight"); // 23:30 IST
  });

  it("the group text never claims everyone's prices are open", () => {
    const msg = offerGroupMessage({ name: "Christmas offer", endsAt: end.toISOString() }, NOW);
    expect(msg).toContain("Christmas offer from The Memory Deals");
    expect(msg).toContain("many of our past buyers, till 26 Dec");
    expect(msg).toContain("registered number");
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
