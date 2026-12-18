"use client";

import * as React from "react";
import { Search, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { searchDeviceModelsAction } from "@/server/actions/device-models";
import { ModelQuickAdd } from "./ModelQuickAdd";
import { ModelColorsEditor, type ModelColors } from "./ModelColorsEditor";

/**
 * AllocationField — the product editor's "Model allocation" controls:
 * the require-a-breakdown toggle plus an OPTIONAL model allow-list.
 *
 * The allow-list takes a search per model OR whole groups at once (Quick
 * add: "All Apple", "iPhone 18", "Galaxy S series"), and renders the picked
 * models as removable chips. Leaving it EMPTY allows every ACTIVE model of
 * every brand — only right for a product that truly fits any phone. Most
 * glass is cut for one family (owner, Dec 2026: an iPhone-only glass must
 * never offer Vivo), so the editor says plainly what empty means.
 *
 * Products sold in colours (camera rings) also list each model's colours —
 * see ModelColorsEditor.
 */

export interface AllocationModelRef {
  id: string;
  name: string;
}

export function AllocationField({
  enabled,
  onEnabledChange,
  models,
  onModelsChange,
  colors,
  onColorsChange,
  disabled = false,
}: {
  enabled: boolean;
  onEnabledChange: (on: boolean) => void;
  models: AllocationModelRef[];
  onModelsChange: (models: AllocationModelRef[]) => void;
  colors: ModelColors;
  onColorsChange: (colors: ModelColors) => void;
  disabled?: boolean;
}) {
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<AllocationModelRef[]>([]);
  const [searching, setSearching] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const seq = React.useRef(0);

  // Debounced admin search (unscoped — the editor picks from the full master).
  React.useEffect(() => {
    if (!open || !enabled) return;
    const mine = ++seq.current;
    const handle = setTimeout(async () => {
      setSearching(true);
      try {
        const result = await searchDeviceModelsAction({ query, limit: 20 });
        if (seq.current === mine && result.ok) {
          setResults(
            result.data.map((m) => ({ id: m.id, name: m.name })),
          );
        }
      } finally {
        if (seq.current === mine) setSearching(false);
      }
    }, 250);
    return () => clearTimeout(handle);
  }, [query, open, enabled]);

  const chosen = new Set(models.map((m) => m.id));

  function addModel(model: AllocationModelRef) {
    if (chosen.has(model.id)) return;
    onModelsChange([...models, model]);
    setQuery("");
    setOpen(false);
  }

  function removeModel(id: string) {
    onModelsChange(models.filter((m) => m.id !== id));
  }

  return (
    <div className="space-y-3">
      <label className="flex items-center justify-between gap-4 rounded-lg border border-border px-3 py-2.5">
        <span className="text-sm">
          <span className="font-medium text-foreground">
            Require a per-model breakdown
          </span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            Buyers pick models from the master list (Admin → Models) and set a
            quantity for each; the cart line total follows the split.
          </span>
        </span>
        <Switch
          checked={enabled}
          onCheckedChange={onEnabledChange}
          disabled={disabled}
          aria-label="Require a per-model breakdown"
        />
      </label>

      {enabled ? (
        <div className="space-y-2 rounded-lg border border-border px-3 py-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-xs font-medium text-foreground">
              Models this product is for{" "}
              <span className="font-normal text-muted-foreground">
                — buyers see only these
              </span>
            </p>
            {models.length > 0 ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onModelsChange([])}
                className="shrink-0 text-xs font-medium text-muted-foreground hover:text-destructive"
              >
                Clear all
              </button>
            ) : null}
          </div>

          <div className="relative max-w-sm">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={query}
              disabled={disabled}
              onChange={(e) => {
                setQuery(e.target.value);
                setOpen(true);
              }}
              onFocus={() => setOpen(true)}
              onBlur={() => setTimeout(() => setOpen(false), 150)}
              placeholder="Search models to allow…"
              className="pl-8"
              aria-label="Search device models to allow"
            />
            {searching ? (
              <Spinner className="absolute right-2.5 top-1/2 size-4 -translate-y-1/2" />
            ) : null}

            {open && (query.trim() !== "" || results.length > 0) ? (
              <ul
                role="listbox"
                aria-label="Matching models"
                className="absolute inset-x-0 top-full z-30 mt-1 max-h-56 overflow-auto rounded-lg border border-border bg-popover p-1 shadow-lg"
              >
                {results.length === 0 && !searching ? (
                  <li className="px-2.5 py-2 text-sm text-muted-foreground">
                    No models match “{query}”.
                  </li>
                ) : (
                  results.map((m) => {
                    const taken = chosen.has(m.id);
                    return (
                      <li key={m.id}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={taken}
                          disabled={taken}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            addModel(m);
                          }}
                          className={cn(
                            "flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-sm",
                            taken
                              ? "cursor-default text-muted-foreground"
                              : "hover:bg-muted",
                          )}
                        >
                          <span className="truncate">{m.name}</span>
                          {taken ? (
                            <span className="ml-2 shrink-0 text-xs">Added</span>
                          ) : null}
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            ) : null}
          </div>

          <ModelQuickAdd models={models} onModelsChange={onModelsChange} disabled={disabled} />

          {models.length > 0 ? (
            <p className="pt-1 text-xs font-medium text-foreground tabular-nums">
              {models.length} {models.length === 1 ? "model" : "models"} allowed
            </p>
          ) : null}
          {models.length > 0 ? (
            <div className="flex max-h-48 flex-wrap gap-1.5 overflow-auto">
              {models.map((m) => (
                <span
                  key={m.id}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 py-0.5 pl-2.5 pr-1 text-xs"
                >
                  {m.name}
                  <button
                    type="button"
                    aria-label={`Remove ${m.name}`}
                    disabled={disabled}
                    onClick={() => removeModel(m.id)}
                    className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X aria-hidden className="size-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              No list yet — buyers will see <strong>every</strong> model of
              every brand. If this product is only for some phones (e.g. only
              iPhones), add them above.
            </p>
          )}
        </div>
      ) : null}

      {enabled ? (
        <ModelColorsEditor
          models={models}
          colors={colors}
          onColorsChange={onColorsChange}
          disabled={disabled}
        />
      ) : null}
    </div>
  );
}
