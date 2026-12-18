"use client";

import * as React from "react";
import { Copy, Plus, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { cleanColorName, colorKey, MAX_COLORS_PER_MODEL } from "@/lib/allocation";
import { ColorDot } from "@/components/storefront/allocation/ColorChoice";

import type { AllocationModelRef } from "./AllocationField";

/**
 * ModelColorsEditor — "which colours does each model come in?" for products
 * sold by colour (AR+AF camera rings: iPhone 17 Pro → Black, Silver, Orange).
 * Buyers then pick a colour for every model they add, and the order and PDF
 * read "iPhone 17 Pro — Silver".
 *
 * Built for a long chart: one colour list for the product (type once, or tap
 * a common colour), then per model just tap the colours it comes in.
 * "Same as above" copies the previous model's colours (11 / 12 / 12 mini
 * usually match).
 */

const COMMON = [
  "Black",
  "Silver",
  "Gold",
  "Blue",
  "Sierra Blue",
  "Green",
  "Pink",
  "Purple",
  "Orange",
  "Titanium Grey",
  "White",
  "Red",
];

export type ModelColors = Record<string, string[]>;

export function ModelColorsEditor({
  models,
  colors,
  onColorsChange,
  disabled = false,
}: {
  models: AllocationModelRef[];
  colors: ModelColors;
  onColorsChange: (next: ModelColors) => void;
  disabled?: boolean;
}) {
  const inUse = React.useMemo(() => {
    const seen = new Map<string, string>();
    for (const m of models) for (const c of colors[m.id] ?? []) if (!seen.has(colorKey(c))) seen.set(colorKey(c), c);
    return [...seen.values()];
  }, [models, colors]);
  const [extra, setExtra] = React.useState<string[]>([]);
  const palette = React.useMemo(() => {
    const keys = new Set(inUse.map(colorKey));
    return [...inUse, ...extra.filter((c) => !keys.has(colorKey(c)))];
  }, [inUse, extra]);
  const [on, setOn] = React.useState(inUse.length > 0);
  const [draft, setDraft] = React.useState("");

  const withColors = models.filter((m) => (colors[m.id]?.length ?? 0) > 0).length;
  const paletteKeys = new Set(palette.map(colorKey));

  function addToPalette(raw: string) {
    const name = cleanColorName(raw);
    if (!name || paletteKeys.has(colorKey(name))) return;
    setExtra((prev) => [...prev, name]);
  }

  function addDraft() {
    addToPalette(draft);
    setDraft("");
  }

  function setModel(id: string, list: string[]) {
    const next = { ...colors };
    if (list.length > 0) next[id] = list.slice(0, MAX_COLORS_PER_MODEL);
    else delete next[id];
    onColorsChange(next);
  }

  function toggle(id: string, color: string) {
    const list = colors[id] ?? [];
    const has = list.some((c) => colorKey(c) === colorKey(color));
    // Keep the product's palette order, so every model reads the same way.
    const nextKeys = new Set(list.map(colorKey));
    if (has) nextKeys.delete(colorKey(color));
    else nextKeys.add(colorKey(color));
    setModel(id, palette.filter((c) => nextKeys.has(colorKey(c))));
  }

  function setOff() {
    setOn(false);
    const next = { ...colors };
    for (const m of models) delete next[m.id];
    onColorsChange(next);
  }

  return (
    <div className="space-y-2 rounded-lg border border-border px-3 py-2.5">
      <label className="flex items-center justify-between gap-4">
        <span className="text-sm">
          <span className="font-medium text-foreground">Sold in colours</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            For camera rings, cases… Buyers pick a colour for every model; the
            order and PDF show it (“iPhone 17 Pro — Silver”).
          </span>
        </span>
        <Switch
          checked={on}
          onCheckedChange={(v) => (v ? setOn(true) : setOff())}
          disabled={disabled}
          aria-label="Sold in colours"
        />
      </label>

      {on ? (
        models.length === 0 ? (
          <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            Add the models this product is for first — then pick colours for each.
          </p>
        ) : (
          <>
            {/* ---- The product's colour list ---- */}
            <div className="space-y-1.5 rounded-md bg-muted/40 p-2.5">
              <p className="text-xs font-medium text-foreground">
                1. Colours this product comes in
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {palette.map((c) => {
                  const used = inUse.some((u) => colorKey(u) === colorKey(c));
                  return (
                    <span
                      key={c}
                      className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-background pr-1 pl-2.5 text-xs"
                    >
                      <ColorDot color={c} />
                      {c}
                      {used ? (
                        <span className="w-1" />
                      ) : (
                        <button
                          type="button"
                          aria-label={`Remove ${c} from the colour list`}
                          disabled={disabled}
                          onClick={() => setExtra((prev) => prev.filter((x) => colorKey(x) !== colorKey(c)))}
                          className="inline-flex size-5 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <X aria-hidden className="size-3" />
                        </button>
                      )}
                    </span>
                  );
                })}
                <div className="flex items-center gap-1">
                  <Input
                    value={draft}
                    disabled={disabled}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      // Inside the product form: Enter adds the colour, never submits.
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addDraft();
                      }
                    }}
                    placeholder="Add a colour…"
                    aria-label="Add a colour to this product"
                    maxLength={30}
                    className="h-7 w-36 text-xs"
                  />
                  <button
                    type="button"
                    onClick={addDraft}
                    disabled={disabled || cleanColorName(draft) === ""}
                    className="inline-flex h-7 items-center rounded-md bg-primary px-2 text-xs font-medium text-primary-foreground disabled:opacity-40"
                  >
                    Add
                  </button>
                </div>
              </div>
              {COMMON.some((c) => !paletteKeys.has(colorKey(c))) ? (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[11px] text-muted-foreground">Quick:</span>
                  {COMMON.filter((c) => !paletteKeys.has(colorKey(c))).map((c) => (
                    <button
                      key={c}
                      type="button"
                      disabled={disabled}
                      onClick={() => addToPalette(c)}
                      aria-label={`Add ${c} to the colour list`}
                      className="inline-flex h-6 items-center gap-1 rounded-full border border-dashed border-border px-2 text-[11px] text-muted-foreground hover:border-primary/60 hover:text-foreground"
                    >
                      <Plus aria-hidden className="size-3" />
                      {c}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {/* ---- Per model ---- */}
            <div className="flex items-baseline justify-between gap-3 pt-1">
              <p className="text-xs font-medium text-foreground">
                2. Tap the colours each model comes in
              </p>
              <p
                className={cn(
                  "shrink-0 text-xs tabular-nums",
                  withColors === models.length ? "text-success" : "text-muted-foreground",
                )}
              >
                {withColors} of {models.length} done
              </p>
            </div>
            {palette.length === 0 ? (
              <p className="text-xs text-muted-foreground">Add the colours above first.</p>
            ) : (
              <ul className="max-h-[28rem] divide-y divide-border overflow-auto rounded-md border border-border" aria-label="Colours per model">
                {models.map((m, i) => {
                  const list = colors[m.id] ?? [];
                  const keys = new Set(list.map(colorKey));
                  const prev = i > 0 ? colors[models[i - 1].id] ?? [] : [];
                  return (
                    <li key={m.id} className={cn("px-2.5 py-2", list.length === 0 && "bg-amber-50/60 dark:bg-amber-950/20")}>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium [overflow-wrap:anywhere]">{m.name}</p>
                        {prev.length > 0 ? (
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => setModel(m.id, prev)}
                            aria-label={`Give ${m.name} the same colours as ${models[i - 1].name}`}
                            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <Copy aria-hidden className="size-3" /> Same as above
                          </button>
                        ) : null}
                      </div>
                      <div role="group" aria-label={`Colours for ${m.name}`} className="mt-1.5 flex flex-wrap gap-1.5">
                        {palette.map((c) => {
                          const pressed = keys.has(colorKey(c));
                          return (
                            <button
                              key={c}
                              type="button"
                              aria-pressed={pressed}
                              disabled={disabled}
                              onClick={() => toggle(m.id, c)}
                              className={cn(
                                "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                                pressed
                                  ? "border-primary bg-primary/10 font-semibold text-foreground"
                                  : "border-border text-muted-foreground hover:bg-muted",
                              )}
                            >
                              <ColorDot color={c} />
                              {c}
                            </button>
                          );
                        })}
                      </div>
                      {list.length === 0 ? (
                        <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-300">
                          No colours — buyers order this model without a colour.
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )
      ) : null}
    </div>
  );
}
