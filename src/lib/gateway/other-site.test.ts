import { describe, expect, it } from "vitest";

import { otherSiteForCode, type SiteForCodes } from "@/lib/gateway/other-site";

const fbd: SiteForCodes = {
  id: "g1",
  name: "Faridabad",
  host: "fbd.thememorydeals.com",
  isActive: true,
  entryCodes: [
    { id: "c1", code: "TMD-VSG", adminId: null, label: null },
    { id: "c2", code: "TMD-BMR", adminId: null, label: null },
  ],
};
const mainGate = { enabled: true, code: "TMD-SEC8" };
const base = { gateways: [fbd], mainGate, mainUrl: "https://www.thememorydeals.com" };

describe("otherSiteForCode", () => {
  it("names the Faridabad site for its code typed on the main site", () => {
    expect(otherSiteForCode("tmd-vsg", { ...base, currentGatewayId: null })).toEqual({
      name: "Faridabad",
      url: "https://fbd.thememorydeals.com/",
    });
  });

  it("names the main site for its code typed on Faridabad", () => {
    expect(otherSiteForCode("TMD-SEC8", { ...base, currentGatewayId: "g1" })?.url).toBe("https://www.thememorydeals.com/");
  });

  it("reveals nothing for a code that opens no site, an inactive site, or this same site", () => {
    expect(otherSiteForCode("WRONG", { ...base, currentGatewayId: null })).toBeNull();
    expect(otherSiteForCode("TMD-VSG", { ...base, gateways: [{ ...fbd, isActive: false }], currentGatewayId: null })).toBeNull();
    expect(otherSiteForCode("TMD-VSG", { ...base, currentGatewayId: "g1" })).toBeNull();
    expect(otherSiteForCode("  ", { ...base, currentGatewayId: null })).toBeNull();
  });

  it("does not point at the main site when its gate is off", () => {
    expect(otherSiteForCode("TMD-SEC8", { ...base, mainGate: { enabled: false, code: "" }, currentGatewayId: "g1" })).toBeNull();
  });
});
