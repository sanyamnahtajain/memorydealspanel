import { describe, expect, it } from "vitest";

import { gatewayBadgeFor } from "@/lib/gateway/config";

const fbd = { id: "g1", badgeLabel: "Local", localCities: ["Faridabad", "Palwal"], name: "Faridabad" };

describe("gatewayBadgeFor (29 Dec: site shops vs area shops on the main site)", () => {
  it("names the site for a shop that belongs to it", () => {
    expect(gatewayBadgeFor([fbd], { gatewayId: "g1", city: "Delhi" })).toBe("Faridabad site");
  });
  it("says main site for an area shop that is not on the site", () => {
    expect(gatewayBadgeFor([fbd], { gatewayId: null, city: "faridabad" })).toBe("Local · main site");
  });
  it("shows nothing for other shops or a site that no longer exists", () => {
    expect(gatewayBadgeFor([fbd], { gatewayId: null, city: "Delhi" })).toBeNull();
    expect(gatewayBadgeFor([fbd], { gatewayId: "gone", city: "Faridabad" })).toBeNull();
  });
  it("falls back to the badge label when the site name is unknown", () => {
    expect(gatewayBadgeFor([{ ...fbd, name: undefined }], { gatewayId: "g1" })).toBe("Local");
  });
});
