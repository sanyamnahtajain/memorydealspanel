"use client";

import * as React from "react";
import { ChevronRight, ClipboardPaste, Search, Smartphone, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { perModelRules } from "@/lib/allocation";
import { normalizeModelText } from "@/lib/allocation-paste";
import { MAX_BREAKDOWN_ENTRIES } from "@/lib/schemas/cart";
import { matchBreakdownPasteAction } from "@/server/actions/allocation-paste";

import {
  allocationRowKey,
  modelsLabel,
  needsColor,
  rowIssueText,
  rowLabel,
  setRowColor,
  setRowQty,
  summarizeAllocation,
  type AllocationRow,
} from "./allocation-rows";
import { ColorTag, PickColorChips } from "./ColorChoice";
import { ModelPicker } from "./ModelPicker";
import { ModelQtyStepper } from "./ModelQtyStepper";
import { prefetchModelCatalog } from "./use-model-catalog";

export { allocationRowKey, type AllocationRow } from "./allocation-rows";

/**
 * ModelAllocationBuilder — the "10 × Galaxy S23, 20 × iPhone 15…" editor,
 * built for BULK: a shopkeeper splitting 1000 pcs across 100 models must get
 * through it fast, on a phone.
 *
 *   - One big "Add models" button opens the model picker (ModelPicker): a
 *     full-screen sheet on phones, a two-pane dialog on desktop — brands,
 *     series, ADD → stepper on every row, instant search. (Customer report,
 *     Dec 2026: a Samsung glass listed only iPhones in the old dropdown.)
 *   - The chosen models stay listed here with pack steppers and inline
 *     per-model errors (mirroring exactly what the server will enforce);
 *     a long list gets its own find box.
 *   - Paste mode: paste "S23 Ultra 20" lines and the rows fill themselves
 *     (server-side fuzzy match); a line matching no master model is kept AS
 *     TYPED and called out plainly in the report.
 *   - A pinned "N models · M pcs" bar tracks the running total.
 *
 * Controlled: `value` + `onChange` — the parent (add-to-cart / cart edit)
 * owns submission. This component never talks to the cart itself.
 */

export interface ModelAllocationBuilderProps {
  value: AllocationRow[];
  onChange: (rows: AllocationRow[]) => void;
  /** Scope the picker to this product's allocation restriction. */
  productId: string;
  moq?: number | null;
  packMultiple?: number | null;
  /** Per-model minimum from the allocation config, when defined. */
  minPerModel?: number | null;
  disabled?: boolean;
  className?: string;
}

interface PasteReport {
  filled: number;
  /** Typed names that matched no master model — kept as custom lines. */
  addedAsTyped: string[];
  unreadable: string[];
  overflow: number;
  capped: boolean;
}

/** Show the "find in your list" box once the list is this long. */
const FIND_AFTER = 6;

export function ModelAllocationBuilder({
  value,
  onChange,
  productId,
  moq,
  packMultiple,
  minPerModel,
  disabled = false,
  className,
}: ModelAllocationBuilderProps) {
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [find, setFind] = React.useState("");

  const [pasteOpen, setPasteOpen] = React.useState(false);
  const [pasteText, setPasteText] = React.useState("");
  const [pasteBusy, setPasteBusy] = React.useState(false);
  const [pasteError, setPasteError] = React.useState<string | null>(null);
  const [pasteReport, setPasteReport] = React.useState<PasteReport | null>(null);

  const rules = perModelRules(minPerModel, packMultiple);
  const summary = summarizeAllocation(value, { moq, packMultiple, rules });

  const findNorm = value.length > FIND_AFTER ? normalizeModelText(find) : "";
  const visibleRows =
    findNorm === "" ? value : value.filter((r) => normalizeModelText(rowLabel(r)).includes(findNorm));
  const hiddenCount = value.length - visibleRows.length;

  function setQty(rowKey: string, qty: number) {
    onChange(setRowQty(value, rowKey, qty));
  }

  async function handlePasteFill() {
    const text = pasteText.trim();
    if (text === "" || pasteBusy) return;
    setPasteBusy(true);
    setPasteError(null);
    setPasteReport(null);
    try {
      const result = await matchBreakdownPasteAction({ productId, text });
      if (!result.ok) {
        setPasteError(result.message);
        return;
      }
      // Merge: pasted quantity REPLACES the row's quantity (predictable when
      // re-pasting a corrected list); new models append in pasted order.
      // Custom (typed) rows merge on their normalized name, master rows on id.
      const merged = [...value];
      const indexByKey = new Map(
        merged.map((r, i) => [allocationRowKey(r), i] as const),
      );
      let capped = false;
      for (const row of result.rows) {
        const key = allocationRowKey(row);
        const at = indexByKey.get(key);
        if (at !== undefined) {
          merged[at] = { ...merged[at], qty: row.qty };
        } else if (merged.length < MAX_BREAKDOWN_ENTRIES) {
          merged.push({
            modelId: row.modelId,
            ...(row.custom ? { custom: true } : {}),
            name: row.name,
            qty: row.qty,
            // Sold by colour: the row asks for one before it can be added.
            ...(row.colors ? { colors: row.colors } : {}),
          });
        } else {
          capped = true;
        }
      }
      onChange(merged);
      setPasteReport({
        filled: result.rows.length,
        addedAsTyped: result.addedAsTyped,
        unreadable: result.unreadable,
        overflow: result.overflow,
        capped,
      });
    } catch {
      setPasteError("Could not read your list. Please try again.");
    } finally {
      setPasteBusy(false);
    }
  }
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {/* ---- Open the picker ---- */}
      <button
        type="button"
        disabled={disabled}
        onPointerEnter={() => prefetchModelCatalog(productId)}
        onPointerDown={() => prefetchModelCatalog(productId)}
        onFocus={() => prefetchModelCatalog(productId)}
        onClick={() => setPickerOpen(true)}
        aria-haspopup="dialog"
        className="group flex min-h-14 w-full items-center gap-3 rounded-xl border-2 border-dashed border-primary/40 bg-primary/[0.04] px-3.5 py-2.5 text-left outline-none transition-colors hover:border-primary/70 hover:bg-primary/[0.07] focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.99] disabled:opacity-50"
      >
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Smartphone aria-hidden className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-foreground">
            {value.length > 0 ? "Add more models" : "Add models"}
          </span>
          <span className="block text-xs text-muted-foreground">
            Pick by brand — Samsung, Apple, Vivo… or search
          </span>
        </span>
        <ChevronRight aria-hidden className="size-5 shrink-0 text-primary transition-transform group-hover:translate-x-0.5" />
      </button>

      <ModelPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        productId={productId}
        value={value}
        onChange={onChange}
        rules={rules}
        summary={summary}
        disabled={disabled}
      />

      {/* ---- Paste toggle (secondary) ---- */}
      <div className="-mt-1 flex justify-end">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled}
          onClick={() => setPasteOpen((v) => !v)}
          aria-expanded={pasteOpen}
          className="h-8 gap-1.5 px-2 text-muted-foreground"
        >
          <ClipboardPaste aria-hidden className="size-3.5" />
          {pasteOpen ? "Close paste" : "Paste list"}
        </Button>
      </div>

      {/* ---- Paste mode ---- */}
      {pasteOpen ? (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-2.5">
          <p className="text-xs text-muted-foreground">
            One model per line — name, then how many. Example: “S23 Ultra 20”.
          </p>
          <textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            disabled={disabled || pasteBusy}
            rows={5}
            placeholder={"S23 Ultra 20\niPhone 15 30\nRedmi Note 13 50"}
            aria-label="Paste your model list"
            className="w-full resize-y rounded-lg border border-input bg-background px-2.5 py-2 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
          />
          {pasteError ? (
            <p role="alert" className="text-xs text-destructive">
              {pasteError}
            </p>
          ) : null}
          {pasteReport ? (
            <div className="flex flex-col gap-1 text-xs" aria-live="polite">
              {pasteReport.filled > 0 ? (
                <p className="text-success">
                  Filled {pasteReport.filled}{" "}
                  {pasteReport.filled === 1 ? "model" : "models"}.
                </p>
              ) : null}
              {pasteReport.addedAsTyped.length > 0 ? (
                <p className="text-amber-700 dark:text-amber-300">
                  Not in our list — added as typed:{" "}
                  {pasteReport.addedAsTyped.join(", ")}
                </p>
              ) : null}
              {pasteReport.unreadable.length > 0 ? (
                <p className="text-amber-700 dark:text-amber-300">
                  No quantity found: {pasteReport.unreadable.join(", ")}
                </p>
              ) : null}
              {pasteReport.overflow > 0 ? (
                <p className="text-amber-700 dark:text-amber-300">
                  Only the first 500 lines were used.
                </p>
              ) : null}
              {pasteReport.capped ? (
                <p className="text-amber-700 dark:text-amber-300">
                  A list can hold at most {MAX_BREAKDOWN_ENTRIES} models.
                </p>
              ) : null}
            </div>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={disabled || pasteBusy || pasteText.trim() === ""}
            aria-busy={pasteBusy || undefined}
            onClick={handlePasteFill}
            className="gap-1.5"
          >
            {pasteBusy ? <Spinner className="size-3.5" /> : null}
            {pasteBusy ? "Filling…" : "Fill models"}
          </Button>
        </div>
      ) : null}

      {/* ---- Chosen models ---- */}
      {value.length === 0 ? null : (
        <>
          {value.length > FIND_AFTER ? (
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={find}
                onChange={(e) => setFind(e.target.value)}
                placeholder={`Find in your ${value.length} models…`}
                aria-label="Find in your list"
                className="h-10 w-full rounded-lg border border-input bg-transparent pr-9 pl-8 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm [&::-webkit-search-cancel-button]:hidden"
              />
              {find ? (
                <button
                  type="button"
                  aria-label="Clear find"
                  onClick={() => setFind("")}
                  className="absolute top-1/2 right-1 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
                >
                  <X aria-hidden className="size-4" />
                </button>
              ) : null}
            </div>
          ) : null}
          {hiddenCount > 0 ? (
            <p className="text-xs text-muted-foreground">
              Showing {visibleRows.length} of {value.length} models — clear the
              search to see all.
            </p>
          ) : null}
          <ul className="flex max-h-80 flex-col gap-1.5 overflow-auto overscroll-contain">
            {visibleRows.map((row) => {
              const key = allocationRowKey(row);
              const issue = rowIssueText(row, rules);
              const label = rowLabel(row);
              const errorId = issue
                ? `alloc-issue-${key.replace(/[^\p{L}\p{N}_-]+/gu, "-")}`
                : undefined;
              return (
                <li
                  key={key}
                  className={cn(
                    "rounded-lg border bg-background px-2.5 py-1.5",
                    issue ? "border-destructive/60" : "border-border",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    {/* Owner rules: NEVER truncate the model name — a buyer
                        must see exactly what they typed (break-words wraps
                        even unbroken strings) — and typed rows carry NO
                        "custom" badge: to the buyer their own model is just
                        a model. (Admins still see typed names verbatim on
                        the order breakdown.) */}
                    <span className="min-w-0 flex-1 py-1.5 text-sm [overflow-wrap:anywhere]">
                      {row.name}
                      {row.color ? (
                        <ColorTag color={row.color} className="mt-0.5 flex text-muted-foreground" />
                      ) : null}
                    </span>
                    <ModelQtyStepper
                      name={label}
                      qty={row.qty}
                      pack={rules.pack}
                      onChange={(n) => setQty(key, n)}
                      disabled={disabled}
                      invalid={Boolean(issue)}
                      describedBy={errorId}
                    />
                    <button
                      type="button"
                      aria-label={`Remove ${label}`}
                      disabled={disabled}
                      onClick={() => setQty(key, 0)}
                      className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40 md:size-8"
                    >
                      <X aria-hidden className="size-4" />
                    </button>
                  </div>
                  {issue ? (
                    <p id={errorId} className="mt-1 text-xs text-destructive">
                      {issue}
                    </p>
                  ) : null}
                  {needsColor(row) ? (
                    <PickColorChips
                      model={row.name}
                      colors={row.colors ?? []}
                      disabled={disabled}
                      onPick={(c) => onChange(setRowColor(value, key, c))}
                      className="mt-1.5 mb-0.5"
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {/* ---- Pinned running total vs the MOQ / pack rules ---- */}
      <div
        className={cn(
          "flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm",
          summary.tone === "ok"
            ? "bg-success/10 text-success"
            : summary.tone === "error"
              ? "bg-destructive/10 text-destructive"
              : "bg-amber-500/10 text-amber-700 dark:text-amber-300",
        )}
        aria-live="polite"
      >
        <span className="font-medium tabular-nums">
          {modelsLabel(summary.models)} · {summary.pcs} pcs
        </span>
        <span className="text-right text-xs">{summary.hint}</span>
      </div>
    </div>
  );
}
