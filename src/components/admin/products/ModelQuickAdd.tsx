"use client";

import * as React from "react";
import { Check, Plus, RotateCw } from "lucide-react";

import { cn } from "@/lib/utils";
import { summarizeBrands, type BrandedModel } from "@/lib/device-brands";
import { groupBySeries } from "@/lib/device-series";
import { deviceModelCatalogAction } from "@/server/actions/device-models";
import type { AllocationModelRef } from "./AllocationField";

/**
 * ModelQuickAdd — fill a product's model list in a tap or two instead of a
 * search per model (owner, Dec 2026: "not every tempered glass comes for
 * Android — an iPhone-only glass must show only iPhones").
 *
 * Pick a brand, then add a whole group: "All Apple", "iPhone 18",
 * "Galaxy S series"… A group that is already fully in the list shows ✓ and a
 * tap takes it back out. Works on the full master list (loaded once).
 */
export function ModelQuickAdd({
  models,
  onModelsChange,
  disabled = false,
}: {
  models: AllocationModelRef[];
  onModelsChange: (models: AllocationModelRef[]) => void;
  disabled?: boolean;
}) {
  const [all, setAll] = React.useState<BrandedModel[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const [brand, setBrand] = React.useState<string | null>(null);

  React.useEffect(() => {
    let live = true;
    deviceModelCatalogAction({})
      .then((res) => {
        if (!live) return;
        if (res.ok) {
          setAll(res.data.models);
          setFailed(false);
        } else setFailed(true);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [attempt]);

  const chosen = React.useMemo(() => new Set(models.map((m) => m.id)), [models]);
  const brands = React.useMemo(() => (all ? summarizeBrands(all) : []), [all]);
  const brandModels = React.useMemo(
    () => (all && brand ? all.filter((m) => m.brand === brand) : []),
    [all, brand],
  );
  const groups = React.useMemo(
    () => [
      { key: "all", label: `All ${brand ?? ""}`, models: brandModels },
      ...groupBySeries(brandModels).map((s) => ({ key: s.series.key, label: s.series.label, models: s.models })),
    ],
    [brand, brandModels],
  );
  const pickedIn = (list: readonly BrandedModel[]) => list.filter((m) => chosen.has(m.id)).length;

  function toggleGroup(list: readonly BrandedModel[]) {
    if (list.length === 0) return;
    if (list.every((m) => chosen.has(m.id))) {
      const drop = new Set(list.map((m) => m.id));
      onModelsChange(models.filter((m) => !drop.has(m.id)));
    } else {
      onModelsChange([
        ...models,
        ...list.filter((m) => !chosen.has(m.id)).map((m) => ({ id: m.id, name: m.name })),
      ]);
    }
  }

  if (failed) {
    return (
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        Could not load the model list.
        <button
          type="button"
          onClick={() => setAttempt((n) => n + 1)}
          className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
        >
          <RotateCw aria-hidden className="size-3" /> Try again
        </button>
      </p>
    );
  }

  if (!all) {
    return (
      <div aria-hidden className="flex flex-wrap gap-1.5">
        {Array.from({ length: 8 }, (_, i) => (
          <span key={i} className="h-7 w-20 animate-pulse rounded-full bg-muted" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">Quick add — pick a brand, then a whole group:</p>
      <div role="group" aria-label="Brands" className="flex flex-wrap gap-1.5">
        {brands.map((b) => {
          const n = pickedIn(all.filter((m) => m.brand === b.label));
          const active = brand === b.label;
          return (
            <button
              key={b.label}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => setBrand(active ? null : b.label)}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors",
                active
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-background text-foreground hover:bg-muted",
              )}
            >
              {b.label}
              <span className={cn("tabular-nums", active ? "text-background/70" : "text-muted-foreground")}>
                {n > 0 ? `${n}/${b.count}` : b.count}
              </span>
            </button>
          );
        })}
      </div>

      {brand ? (
        <div role="group" aria-label={`${brand} groups`} className="flex flex-wrap gap-1.5 rounded-lg bg-muted/40 p-2">
          {groups.map((g) => {
            const n = pickedIn(g.models);
            const full = n === g.models.length && n > 0;
            return (
              <button
                key={g.key}
                type="button"
                disabled={disabled}
                onClick={() => toggleGroup(g.models)}
                aria-label={full ? `Remove ${g.label} (${g.models.length})` : `Add ${g.label} (${g.models.length})`}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors",
                  full
                    ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
                    : "border-primary/40 bg-background text-primary hover:bg-primary/5",
                  g.key === "all" && "font-semibold",
                )}
              >
                {full ? <Check aria-hidden className="size-3" strokeWidth={3} /> : <Plus aria-hidden className="size-3" strokeWidth={3} />}
                {g.label}
                <span className={cn("tabular-nums", full ? "text-primary-foreground/80" : "text-muted-foreground")}>
                  {n > 0 && !full ? `${n}/${g.models.length}` : g.models.length}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
