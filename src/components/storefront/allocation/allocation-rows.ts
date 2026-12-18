import { clampQuantity, minOrderableQty } from "@/lib/quantity";
import {
  colorKey,
  modelWithColor,
  perModelIssueText,
  type PerModelRules,
} from "@/lib/allocation";
import type { BreakdownEntryInput } from "@/lib/schemas/cart";
import { normalizeModelText } from "@/lib/allocation-paste";

/**
 * The model split a buyer is building ("10 × Galaxy S23, 20 × iPhone 15"),
 * shared by the inline builder and the full-screen model picker so both
 * read and write exactly the same rows and say exactly the same thing.
 */

export interface AllocationRow {
  /** Master-list model id — NULL for a custom (typed) line. */
  modelId: string | null;
  /** True when the buyer typed this model because the master list lacks it. */
  custom?: boolean;
  name: string;
  qty: number;
  /** The chosen colour, for a model that comes in colours. */
  color?: string | null;
  /**
   * The colours this model comes in, when it has some. A row carrying
   * `colors` but no `color` still needs one picked (a pasted line, or a cart
   * line from before the product was sold by colour).
   */
  colors?: string[];
}

/**
 * Stable identity of a row: the model id (plus colour) for master rows, the
 * normalized typed name for custom rows (which have no id). Used for React
 * keys, the qty updates, and dedupe.
 */
export function allocationRowKey(
  row: Pick<AllocationRow, "modelId" | "name"> & { color?: string | null },
): string {
  if (!row.modelId) return `custom:${normalizeModelText(row.name)}`;
  return row.color ? `${row.modelId}#${colorKey(row.color)}` : row.modelId;
}

/** "iPhone 17 Pro — Silver" — a row as the buyer and the shop read it. */
export function rowLabel(row: Pick<AllocationRow, "name" | "color">): string {
  return modelWithColor(row.name, row.color);
}

/** Does this row still need its colour picked? */
export function needsColor(row: Pick<AllocationRow, "color" | "colors">): boolean {
  return (row.colors?.length ?? 0) > 0 && !row.color;
}

/** The row's problem in plain words (colour first, then the pack rules). */
export function rowIssueText(row: AllocationRow, rules: PerModelRules): string | null {
  if (needsColor(row)) return "Pick a colour";
  return perModelIssueText(row.qty, rules);
}

/**
 * Give a row its colour. When the same model is already listed in that
 * colour, the two merge (quantities add) instead of duplicating.
 */
export function setRowColor(rows: AllocationRow[], key: string, color: string): AllocationRow[] {
  const at = rows.findIndex((r) => allocationRowKey(r) === key);
  if (at < 0) return rows;
  const next = { ...rows[at], color };
  const twin = rows.findIndex((r, i) => i !== at && allocationRowKey(r) === allocationRowKey(next));
  if (twin < 0) return rows.map((r, i) => (i === at ? next : r));
  return rows
    .map((r, i) => (i === twin ? { ...r, qty: r.qty + next.qty } : r))
    .filter((_, i) => i !== at);
}

/** The cart payload for a list of rows. */
export function rowsToBreakdown(rows: readonly AllocationRow[]): BreakdownEntryInput[] {
  return rows.map((r) =>
    r.custom || r.modelId === null
      ? { custom: true as const, name: r.name, qty: r.qty }
      : { modelId: r.modelId, qty: r.qty, ...(r.color ? { color: r.color } : {}) },
  );
}

/** Set one row's quantity; 0 or less removes it. */
export function setRowQty(rows: AllocationRow[], key: string, qty: number): AllocationRow[] {
  if (qty <= 0) return rows.filter((r) => allocationRowKey(r) !== key);
  return rows.map((r) => (allocationRowKey(r) === key ? { ...r, qty } : r));
}

export type SummaryTone = "idle" | "ok" | "warn" | "error";

export interface AllocationSummary {
  models: number;
  pcs: number;
  /** Rows breaking the per-model pack/minimum rule. */
  issues: number;
  /** Can be added as it stands. */
  ok: boolean;
  tone: SummaryTone;
  /** What to do next, in plain words. */
  hint: string;
}

/** "3 models · 60 pcs — Ready to add" — the running total vs the MOQ/pack rules. */
export function summarizeAllocation(
  rows: readonly AllocationRow[],
  opts: { moq?: number | null; packMultiple?: number | null; rules: PerModelRules },
): AllocationSummary {
  const pcs = rows.reduce((acc, r) => acc + r.qty, 0);
  const floor = minOrderableQty(opts.moq, opts.packMultiple);
  const settled = clampQuantity(pcs, opts.moq, opts.packMultiple);
  const issues = rows.reduce((acc, r) => acc + (rowIssueText(r, opts.rules) ? 1 : 0), 0);
  const colorless = rows.reduce((acc, r) => acc + (needsColor(r) ? 1 : 0), 0);
  const ok = pcs > 0 && settled === pcs && issues === 0;
  const hint =
    colorless > 0 && colorless === issues
      ? `Pick a colour for ${colorless} ${colorless === 1 ? "model" : "models"}`
      : issues > 0
      ? `Fix ${issues} ${issues === 1 ? "model" : "models"} marked in red`
      : pcs === 0
        ? `Minimum ${floor}`
        : ok
          ? "Ready to add"
          : pcs < floor
            ? `Add ${floor - pcs} more (minimum ${floor})`
            : `Round up to ${settled}${opts.rules.pack > 1 ? ` (packs of ${opts.rules.pack})` : ""}`;
  return {
    models: rows.length,
    pcs,
    issues,
    ok,
    tone: issues > 0 ? "error" : ok ? "ok" : pcs === 0 ? "idle" : "warn",
    hint,
  };
}

export function modelsLabel(n: number): string {
  return `${n} ${n === 1 ? "model" : "models"}`;
}
