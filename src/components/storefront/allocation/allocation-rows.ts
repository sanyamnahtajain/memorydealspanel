import { clampQuantity, minOrderableQty } from "@/lib/quantity";
import { perModelIssueText, type PerModelRules } from "@/lib/allocation";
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
}

/**
 * Stable identity of a row: the model id for master rows, the normalized
 * typed name for custom rows (which have no id). Used for React keys, the
 * qty updates, and dedupe.
 */
export function allocationRowKey(row: Pick<AllocationRow, "modelId" | "name">): string {
  return row.modelId ?? `custom:${normalizeModelText(row.name)}`;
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
  const issues = rows.reduce((acc, r) => acc + (perModelIssueText(r.qty, opts.rules) ? 1 : 0), 0);
  const ok = pcs > 0 && settled === pcs && issues === 0;
  const hint =
    issues > 0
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
