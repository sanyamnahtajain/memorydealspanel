import { describe, expect, it } from "vitest";


import {
  buildWhatsAppLink,
  enquiryMessageLines,
  normaliseWhatsAppNumber,
} from "./whatsapp-link";

describe("whatsapp-link (number-free builder)", () => {
  it("normalises a number to bare digits for wa.me", () => {
    expect(normaliseWhatsAppNumber("+91 98765 43210")).toBe("919876543210");
  });

  it("builds a bare link when there is no message", () => {
    expect(buildWhatsAppLink("919876543210")).toBe("https://wa.me/919876543210");
    expect(buildWhatsAppLink("919876543210", ["", ""])).toBe("https://wa.me/919876543210");
  });

  it("URL-encodes a multi-line message", () => {
    const href = buildWhatsAppLink("1", ["Hi", "there"]);
    expect(href).toBe("https://wa.me/1?text=Hi%0Athere");
  });

  it("enquiry lines carry name + SKU, never a price", () => {
    const lines = enquiryMessageLines({ appName: "Shop", productName: "Glass", sku: "G-1" });
    expect(lines[0]).toBe("Hi Shop, I'd like to enquire about:");
    expect(lines).toContain("Glass");
    expect(lines).toContain("SKU: G-1");
    expect(lines.join("\n")).not.toMatch(/₹/);
  });

  it("omits the SKU line when there is no SKU", () => {
    const lines = enquiryMessageLines({ appName: "Shop", productName: "Glass" });
    expect(lines.some((l) => l.startsWith("SKU:"))).toBe(false);
  });
});

describe("buildWhatsAppLink", () => {
  it("round-trips a message exactly, even with & inside a tracking link", () => {
    const text = "Namaste Rakesh, your order MD-1042 is packed.\nTrack: https://track.example.com/parcel?awb=AWB1&lang=en";
    const url = new URL(buildWhatsAppLink("+91 98765 43210", text.split("\n")));
    expect(url.origin + url.pathname).toBe("https://wa.me/919876543210");
    expect([...url.searchParams.keys()]).toEqual(["text"]);
    expect(url.searchParams.get("text")).toBe(text);
  });
});

describe("normaliseWhatsAppNumber — the country-code gap", () => {
  it("prefixes 91 onto a bare 10-digit Indian mobile", () => {
    // THE BUG: legacy/seed customers are stored without +91, and
    // wa.me/9876543210 opens nothing on WhatsApp. Every customer of this
    // shop is Indian, so the 91 default is correct, not a guess.
    expect(normaliseWhatsAppNumber("9876543210")).toBe("919876543210");
  });

  it("handles the trunk-prefix habit (leading 0)", () => {
    expect(normaliseWhatsAppNumber("09876543210")).toBe("919876543210");
  });

  it("leaves an already-international number alone", () => {
    expect(normaliseWhatsAppNumber("+91 98765 43210")).toBe("919876543210");
    expect(normaliseWhatsAppNumber("919876543210")).toBe("919876543210");
  });

  it("does not force 91 onto numbers that are not Indian mobiles", () => {
    // A landline-ish or foreign shape passes through stripped, unprefixed.
    expect(normaliseWhatsAppNumber("0112345678")).toBe("0112345678");
    expect(normaliseWhatsAppNumber("14155552671")).toBe("14155552671");
  });
});
