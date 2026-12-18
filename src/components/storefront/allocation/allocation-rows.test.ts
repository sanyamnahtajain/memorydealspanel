import { describe, expect, it } from "vitest";

import { perModelRules } from "@/lib/allocation";

import {
  allocationRowKey,
  rowsToBreakdown,
  setRowColor,
  summarizeAllocation,
  type AllocationRow,
} from "./allocation-rows";

const M = "m".repeat(24);

describe("allocation rows with colours", () => {
  it("keys a model per colour, and sends the colour to the cart", () => {
    const rows: AllocationRow[] = [
      { modelId: M, name: "iPhone 17", qty: 10, color: "Black" },
      { modelId: M, name: "iPhone 17", qty: 10, color: "Silver" },
    ];
    expect(new Set(rows.map(allocationRowKey)).size).toBe(2);
    expect(rowsToBreakdown(rows)).toEqual([
      { modelId: M, qty: 10, color: "Black" },
      { modelId: M, qty: 10, color: "Silver" },
    ]);
  });

  it("a row still needing a colour blocks the add and says so", () => {
    const rows: AllocationRow[] = [{ modelId: M, name: "iPhone 17", qty: 10, colors: ["Black", "Silver"] }];
    const s = summarizeAllocation(rows, { rules: perModelRules(null, 10), packMultiple: 10 });
    expect(s.ok).toBe(false);
    expect(s.hint).toBe("Pick a colour for 1 model");
  });

  it("picking a colour that is already listed merges the two rows", () => {
    const rows: AllocationRow[] = [
      { modelId: M, name: "iPhone 17", qty: 10, color: "Black" },
      { modelId: M, name: "iPhone 17", qty: 20, colors: ["Black", "Silver"] },
    ];
    const next = setRowColor(rows, M, "Black");
    expect(next).toEqual([{ modelId: M, name: "iPhone 17", qty: 30, color: "Black" }]);
    const other = setRowColor(rows, M, "Silver");
    expect(other.map((r) => [r.color, r.qty])).toEqual([["Black", 10], ["Silver", 20]]);
  });
});
