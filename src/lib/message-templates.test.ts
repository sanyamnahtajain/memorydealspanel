import type { OrderStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";

import { ORDER_STATUS_LABEL } from "@/components/storefront/orders/order-status";
import {
  MESSAGE_USES,
  MESSAGE_USE_KEYS,
  accessMessage,
  fillTemplate,
  messageProblem,
  messageUse,
  offerMessage,
  orderMessage,
  previewValues,
  productMessage,
  type MessageKit,
} from "./message-templates";

const NOW = new Date("2026-12-19T05:00:00.000Z"); // 10:30 IST
const facts = { minOrderPaise: 500_000, shopCode: "TMD-SEC8" };
const kit: MessageKit = {
  texts: Object.fromEntries(MESSAGE_USE_KEYS.map((u) => [u, MESSAGE_USES[u].text])) as MessageKit["texts"],
  facts,
};
const cart = { valuePaise: 12_500_000, lines: 12, updatedAt: NOW.toISOString() };
const shop = { businessName: "Ramesh Mobile", contactName: "Ramesh", cart, expiresAt: "2026-12-26T18:29:59.999Z", ordersTotal: 2 };

describe("built-in texts", () => {
  it.each(MESSAGE_USE_KEYS)("%s is valid and leaves nothing unfilled", (use) => {
    const { text, variables } = messageUse(use);
    expect(messageProblem(text, use)).toBeNull();
    expect(new Set(variables).size).toBe(variables.length);
    expect(fillTemplate(text, previewValues(facts))).not.toMatch(/[{}]|undefined|null/);
  });
});

describe("filling a template", () => {
  it("leaves out lines it has nothing for, without gaps; keeps the rest", () => {
    const text = "Hi {name} ji,\n\nCart: {cart}\n\nCode {shop-code}\nBye";
    expect(fillTemplate(text, { name: "", cart: null, "shop-code": "X" })).toBe("Hi ji,\n\nCode X\nBye");
  });

  it("a value that looks like a variable is never filled in again", () => {
    expect(fillTemplate("Hi {name}", { name: "{shop-code}", "shop-code": "SECRET" })).toBe("Hi {shop-code}");
    expect(fillTemplate("Hi {name}", { name: "A$&B" })).toBe("Hi A$&B");
  });

  it("refuses a misspelt variable, or one this message can't fill", () => {
    expect(messageProblem("Hello {naam}, welcome", "NEW_STOCK")).toContain("{naam} is not a variable");
    expect(messageProblem("Order {order-number} ready", "OFFER_PAST_BUYER")).toContain("can't be filled in");
    expect(messageProblem("  ", "NEW_STOCK")).toBe("Write the message first.");
    expect(messageProblem("x".repeat(1001), "NEW_STOCK")).toContain("1000");
  });
});

describe("shop access and offers", () => {
  it("access: the reminder follows where the shop's access stands", () => {
    expect(accessMessage(kit, shop, NOW)).toContain("ends on 26 Dec.");
    expect(accessMessage(kit, { ...shop, expiresAt: "2026-12-15T06:30:00.000Z" }, NOW)).toContain("ended on 15 Dec.\nRenew it here to see prices and order again: https://thememorydeals.com/account/renew");
    expect(accessMessage(kit, { ...shop, expiresAt: null }, NOW)).toContain("New stock is live");
  });

  it("offer: the owner's approved text, with the shop's details and live settings", () => {
    const msg = offerMessage(kit, shop, NOW);
    expect(msg).toMatch(/^Namaste Ramesh ji,\n/);
    for (const part of ["order karne ke liye dhanyavaad", "26 Dec tak phir se khol diye hain", "kam se kam ₹5,000 ka order", "30 din ka access aur", "Aapke cart mein 12 products", "Shop code: TMD-SEC8"])
      expect(msg).toContain(part);
  });

  it("offer: never thanks a shop that didn't order, and turns urgent on its last 2 days", () => {
    expect(offerMessage(kit, { ...shop, ordersTotal: 0 }, NOW)).not.toContain("dhanyavaad");
    for (const at of ["2026-12-25T05:00:00Z", "2026-12-26T18:00:00Z"])
      expect(offerMessage(kit, shop, new Date(at))).toContain("26 Dec ko band ho rahe hain");
    expect(offerMessage(kit, shop, new Date("2026-12-24T18:00:00Z"))).not.toContain("band ho rahe hain"); // 23:30 IST on the 24th
  });

  it("no cart, no minimum and no shop code: those lines are left out", () => {
    const msg = offerMessage({ ...kit, facts: { minOrderPaise: null, shopCode: null } }, { ...shop, cart: null }, NOW);
    expect(msg).toContain("Order karte hi aapko 30 din");
    expect(msg).not.toMatch(/cart|kam se kam|Shop code|[{}]|\n{3}/);
  });
});

describe("orders and products", () => {
  const o = { orderNumber: "MD-1042", contactName: "Rakesh", businessName: "Rakesh Telecom" };
  const tracking = { courierName: "Bluedart", trackingId: "AWB1", url: "https://track.example.com/p?awb=1&lang=en" };

  it.each(Object.keys(ORDER_STATUS_LABEL) as OrderStatus[])("%s: greets by name, names the order, signs off", (status) => {
    const msg = orderMessage(kit, { ...o, status, tracking: null });
    expect(msg).toContain("Namaste Rakesh, your order MD-1042");
    expect(msg).toContain("— The Memory Deals");
    expect(msg).not.toMatch(/Sent with|Tracking|Track:/);
  });

  it("adds only the tracking details there are, and none to a cancelled order", () => {
    const full = orderMessage(kit, { ...o, status: "DISPATCHED", tracking });
    for (const part of ["dispatched", "Sent with Bluedart.", "Tracking number: AWB1", "Track: https://track.example.com/p?awb=1&lang=en"]) expect(full).toContain(part);
    const some = orderMessage(kit, { ...o, status: "FULFILLED", tracking: { courierName: null, trackingId: "AWB9", url: null } });
    expect(some).toContain("Tracking number: AWB9");
    expect(some).not.toMatch(/Sent with|Track:|\n\n/);
    expect(orderMessage(kit, { ...o, status: "CANCELLED", tracking })).not.toContain("AWB1");
  });

  it("product update falls back to the shop name", () => {
    expect(productMessage(kit, { contactName: " ", businessName: "Rakesh Telecom", product: "Cable (C1)" })).toMatch(/^Namaste Rakesh Telecom,[\s\S]*You ordered Cable \(C1\)/);
  });
});
