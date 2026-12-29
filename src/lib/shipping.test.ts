import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHIPPING_REQUIRED,
  DEFAULT_SHIPPING_SETTINGS,
  NO_EXTRA_REQUIRED,
  REQUIRED_MESSAGE,
  courierChoices,
  courierLabel,
  normalizeMobile,
  parseShippingSettings,
  parseStoredShipping,
  prefillShipping,
  shippingAsText,
  shippingDetailsSchema,
  shippingIssueMessage,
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

describe("required fields (Neeraj, 29 Dec: everything mandatory, a star on each)", () => {
  const all = DEFAULT_SHIPPING_REQUIRED;
  const full = { ...good, landmark: "Near SBI", altMobile: "9811112222" };
  const errorsOf = (input: unknown, req = all) => {
    const r = shippingDetailsSchema(couriers, req).safeParse(input);
    if (r.success) return {};
    const out: Record<string, string> = {};
    for (const i of r.error.issues) out[String(i.path[0])] ??= i.message;
    return out;
  };

  it("defaults to all three required", () => {
    expect(DEFAULT_SHIPPING_REQUIRED).toEqual({ landmark: true, altMobile: true, courier: true });
    expect(shippingDetailsSchema(couriers, all).safeParse(full).success).toBe(true);
  });

  it("marks every missing field at once, even when another field is also wrong", () => {
    const e = errorsOf({ ...good, pin: "12", landmark: "", altMobile: "", courier: "" });
    expect(e).toMatchObject({ pin: expect.any(String), landmark: REQUIRED_MESSAGE, altMobile: REQUIRED_MESSAGE, courier: REQUIRED_MESSAGE });
  });

  it("treats spaces only as empty, and a missing key as empty", () => {
    expect(errorsOf({ ...full, landmark: "   ", courier: "  " })).toMatchObject({ landmark: REQUIRED_MESSAGE, courier: REQUIRED_MESSAGE });
    const { altMobile: _drop, ...noAlt } = full;
    void _drop;
    expect(errorsOf(noAlt)).toMatchObject({ altMobile: REQUIRED_MESSAGE });
  });

  it("checks a required alternate mobile: 10 digits, and not the same as the mobile", () => {
    expect(errorsOf({ ...full, altMobile: "555" }).altMobile).toMatch(/10-digit/);
    expect(errorsOf({ ...full, altMobile: "+91 98765 43210" }).altMobile).toMatch(/different number/);
    expect(errorsOf({ ...full, altMobile: "098111-12222" })).toEqual({});
  });

  it("a legacy 'Other' courier with no name counts as empty", () => {
    expect(errorsOf({ ...full, courier: "Other", courierOther: "" }).courier).toBe(REQUIRED_MESSAGE);
    expect(shippingDetailsSchema(couriers, all).parse({ ...full, courier: "Other", courierOther: "Anjani" }).courier).toBe("Anjani");
  });

  it("each switch turns its field back to optional", () => {
    const loose = { ...full, landmark: "", altMobile: "", courier: "" };
    expect(errorsOf(loose, { ...all, landmark: false })).not.toHaveProperty("landmark");
    expect(errorsOf(loose, { ...all, altMobile: false })).not.toHaveProperty("altMobile");
    expect(errorsOf(loose, { ...all, courier: false })).not.toHaveProperty("courier");
    expect(errorsOf(loose, NO_EXTRA_REQUIRED)).toEqual({});
  });

  it("the admin's own edits (no switches passed) require nothing extra", () => {
    expect(shippingDetailsSchema(couriers).safeParse({ ...good, landmark: "", altMobile: "", courier: "" }).success).toBe(true);
  });

  it("server message names the field", () => {
    const r = shippingDetailsSchema(couriers, all).safeParse({ ...full, landmark: "" });
    expect(r.success).toBe(false);
    if (!r.success) expect(shippingIssueMessage(r.error.issues)).toBe("Landmark is required.");
    expect(shippingIssueMessage([{ path: ["pin"], message: "Enter a 6-digit PIN code" }])).toBe("Enter a 6-digit PIN code");
    expect(shippingIssueMessage([])).toBe("Please fill in the delivery details.");
  });

  it("settings saved before the switches existed parse to all required; a partial object keeps what it has", () => {
    const old = { enabled: true, couriers: ["DTDC"], chargeNote: "", senderName: "", senderAddress: "", senderPhone: "" };
    expect(parseShippingSettings(old).required).toEqual(all);
    expect(parseShippingSettings({ ...old, required: { courier: false } }).required).toEqual({ ...all, courier: false });
    expect(parseShippingSettings({ ...old, required: "junk" })).toEqual(DEFAULT_SHIPPING_SETTINGS);
    expect(shippingSettingsSchema.parse(old).required).toEqual(all);
  });
});

describe("slip paper size setting", () => {
  it("defaults to A5 (also for settings saved before the option) and keeps a chosen size", () => {
    const old = { enabled: true, couriers: ["DTDC"], chargeNote: "", senderName: "", senderAddress: "", senderPhone: "" };
    expect(DEFAULT_SHIPPING_SETTINGS.slipSize).toBe("A5");
    expect(parseShippingSettings(old).slipSize).toBe("A5");
    expect(parseShippingSettings({ ...old, slipSize: "label" }).slipSize).toBe("label");
    expect(parseShippingSettings({ ...old, slipSize: "A4" }).slipSize).toBe("A4");
    expect(shippingSettingsSchema.safeParse({ ...old, slipSize: "A3" }).success).toBe(false);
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
