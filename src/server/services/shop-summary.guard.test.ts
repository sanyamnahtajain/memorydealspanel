import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Lists of shops read a stored summary (shop-summary.ts). Code that writes
 * price access, orders or carts without refreshing it would show the team stale
 * lists, so any file doing such a write must call refreshShopSummaries.
 */
const WRITES = /\b(accessGrant|order|cartItem)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

describe("shop summary stays in step", () => {
  it("every file that writes AccessGrant, Order or CartItem refreshes the summary", () => {
    const writers = sources("src").filter((f) => WRITES.test(readFileSync(f, "utf8")));
    expect(writers.length).toBeGreaterThanOrEqual(6); // the scan really finds them
    const missing = writers.filter((f) => !readFileSync(f, "utf8").match(/refreshShopSummar(ies|yAfterResponse)\(/));
    expect(missing).toEqual([]);
  });
});
