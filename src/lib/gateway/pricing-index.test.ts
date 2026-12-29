import { describe, it, expect } from "vitest";
import type { GatewayPriceRule } from "./config";
import { __pickRuleScan, pickRule } from "./pricing";

/**
 * Long rule lists (one hand-set price per product) use a lookup index; it
 * must pick exactly the rule the plain scan picks, ties included.
 */

const id = (n: number) => n.toString(16).padStart(24, "0");

function randomRules(seed: number, count: number): GatewayPriceRule[] {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const scopes: GatewayPriceRule["scope"][] = ["all", "brand", "category", "product", "variant"];
  return Array.from({ length: count }, (_, i) => {
    const scope = scopes[Math.floor(rnd() * scopes.length)];
    return {
      id: `r${i}`,
      scope,
      targetId: scope === "all" ? null : id(1 + Math.floor(rnd() * 12)),
      kind: "pct",
      value: Math.round(rnd() * 20),
    } as GatewayPriceRule;
  });
}

describe("pickRule index", () => {
  it("matches the scan on random long lists, duplicates and ties included", () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const rules = randomRules(seed, 30 + seed * 5);
      for (let p = 1; p <= 12; p += 1) {
        for (const v of [null, id(p), id(13 - p)]) {
          const t = { productId: id(p), variantId: v, brandId: id(((p + 3) % 12) + 1), categoryId: id(((p + 7) % 12) + 1) };
          expect(pickRule(rules, t)).toBe(__pickRuleScan(rules, t));
        }
      }
    }
  });

  it("an index built for one array is not reused for a grown array", () => {
    const rules = randomRules(7, 40);
    const t = { productId: id(99) };
    expect(pickRule(rules, t)?.id).toBe(__pickRuleScan(rules, t)?.id);
    const grown = [...rules, { id: "new", scope: "product", targetId: id(99), kind: "fixed", value: 100 } as GatewayPriceRule];
    expect(pickRule(grown, t)?.id).toBe("new");
  });
});
