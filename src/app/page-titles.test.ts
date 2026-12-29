import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The root layout adds " · The Memory Deals" (admin: " · TMD Admin") to every
 * page title, so a page's own `title:` must not name the brand again —
 * "Chargers — MemoryDeals · The Memory Deals" read as a mistake.
 */
function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return pages(p);
    return /\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) && !/layout\.tsx$/.test(name) ? [p] : [];
  });
}

describe("page titles", () => {
  it("never repeat the brand name the layout already adds", () => {
    const bad: string[] = [];
    for (const file of pages(join(process.cwd(), "src/app"))) {
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, i) => {
        if (!/^\s*title:/.test(line)) return;
        const ctx = lines.slice(Math.max(0, i - 3), i + 1).join("\n");
        if (/openGraph|twitter/.test(ctx)) return; // share titles carry the name on purpose
        if (/absolute:/.test(line)) return; // skips the layout suffix by design
        if (/MemoryDeals|The Memory Deals|\$\{APP_NAME\}|— Admin["'`]/.test(line)) bad.push(`${file}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });
});
