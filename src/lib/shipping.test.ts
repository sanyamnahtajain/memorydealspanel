import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHIPPING_SETTINGS,
  courierChoices,
  courierLabel,
  normalizeMobile,
  parseShippingSettings,
  parseStoredShipping,
  prefillShipping,
  shippingAsText,
  shippingDetailsSchema,
  shippingSettingsSchema,
} from "./shipping";

const couriers = ["DTDC", "Blue Dart", "Delhivery"];
const good = {
  shopName: "  Sharma   Mobiles ",
  customerName: "Ravi Sharma",
  address: "Shop 12, Main Bazaar, Sector 15",
  landmark: "",
  city: "Faridabad",
  state: "Haryana",
  pin: "121 007",
  mobile: "+91 98765-43210",
  altMobile: "",
  courier: "blue dart",
  courierOther: "ignored",
};

describe("shippingDetailsSchema", () => {
  it("cleans and normalises a good form", () => {
    const r = shippingDetailsSchema(couriers).parse(good);
    expect(r.shopName).toBe("Sharma Mobiles");
    expect(r.pin).toBe("121007");
    expect(r.mobile).toBe("9876543210");
    expect(r.courier).toBe("Blue Dart"); // the admin's spelling
    expect(r.courierOther).toBe(""); // only kept for Other
  });

  it("refuses a bad PIN, a bad mobile and a missing address", () => {
    const r = shippingDetailsSchema(couriers).safeParse({ ...good, pin: "01234", mobile: "12345", address: "x" });
    expect(r.success).toBe(false);
    const paths = r.success ? [] : r.error.issues.map((i) => i.path[0]);
    expect(paths).toEqual(expect.arrayContaining(["pin", "mobile", "address"]));
  });

  it("takes any courier preference as free text, or none (Raghav, 29 Dec)", () => {
    expect(shippingDetailsSchema(couriers).parse({ ...good, courier: "Anjani" }).courier).toBe("Anjani");
    const none = shippingDetailsSchema(couriers).parse({ ...good, courier: "" });
    expect(none.courier).toBe("");
    expect(courierLabel(none)).toBe("Not given");
    // A listed courier keeps the admin's spelling.
    expect(shippingDetailsSchema(couriers).parse({ ...good, courier: "blue dart" }).courier).toBe("Blue Dart");
  });

  it("still reads an old 'Other' choice as its typed name", () => {
    const r = shippingDetailsSchema(couriers).parse({ ...good, courier: "Other", courierOther: "Shree Maruti" });
    expect(courierLabel(r)).toBe("Shree Maruti");
  });

  it("accepts an empty alternate mobile but not a wrong one", () => {
    expect(shippingDetailsSchema(couriers).safeParse({ ...good, altMobile: "" }).success).toBe(true);
    expect(shippingDetailsSchema(couriers).safeParse({ ...good, altMobile: "555" }).success).toBe(false);
  });
});

describe("settings", () => {
  it("falls back to defaults (step off) for missing or broken data", () => {
    expect(parseShippingSettings(null)).toEqual(DEFAULT_SHIPPING_SETTINGS);
    expect(parseShippingSettings({ enabled: "yes" })).toEqual(DEFAULT_SHIPPING_SETTINGS);
    expect(DEFAULT_SHIPPING_SETTINGS.enabled).toBe(false);
  });

  it("dedupes couriers and never stores Other in the list", () => {
    const s = shippingSettingsSchema.parse({
      ...DEFAULT_SHIPPING_SETTINGS,
      couriers: ["DTDC", "dtdc", " Other ", "Blue  Dart"],
    });
    expect(s.couriers).toEqual(["DTDC", "Blue Dart"]);
    expect(courierChoices(s)).toEqual(["DTDC", "Blue Dart", "Other"]);
  });
});

describe("prefill and helpers", () => {
  const shop = { businessName: "Sharma Mobiles", contactName: "Ravi", phone: "+919876543210", city: "Faridabad" };

  it("starts a first order from the sign-up details", () => {
    const p = prefillShipping(null, shop, couriers);
    expect(p).toMatchObject({ shopName: "Sharma Mobiles", customerName: "Ravi", mobile: "9876543210", city: "Faridabad", courier: "" });
  });

  it("reuses the saved details, courier included (it is free text now)", () => {
    const saved = shippingDetailsSchema(couriers).parse(good);
    expect(prefillShipping(saved, shop, couriers).courier).toBe("Blue Dart");
    expect(prefillShipping(saved, shop, ["DTDC"]).courier).toBe("Blue Dart");
  });

  it("parses stored JSON defensively", () => {
    expect(parseStoredShipping(null)).toBeNull();
    expect(parseStoredShipping({ shopName: "x" })).toBeNull();
    const saved = shippingDetailsSchema(couriers).parse(good);
    expect(parseStoredShipping(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });

  it("copies as plain text", () => {
    const t = shippingAsText(shippingDetailsSchema(couriers).parse(good));
    expect(t).toContain("Faridabad, Haryana - 121007");
    expect(t).toContain("Courier: Blue Dart");
  });

  it("normalises Indian mobile formats", () => {
    expect(normalizeMobile("+91 98765 43210")).toBe("9876543210");
    expect(normalizeMobile("098765-43210")).toBe("9876543210");
  });
});

describe("bill PDF address lines", () => {
  it("prints the address, a different delivery mobile and the courier", async () => {
    const { partyAddressLines } = await import("@/server/services/order-pdf");
    const d = shippingDetailsSchema(couriers).parse({ ...good, altMobile: "9811112222" });
    const lines = partyAddressLines(d, "+919876543210");
    expect(lines).toEqual([
      "Shop 12, Main Bazaar, Sector 15",
      "Faridabad, Haryana - 121007",
      "Mobile: 9811112222",
      "Courier: Blue Dart",
    ]);
    expect(partyAddressLines(null, null)).toBeNull();
  });
});
