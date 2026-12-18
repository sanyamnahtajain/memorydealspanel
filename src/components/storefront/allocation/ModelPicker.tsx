"use client";

import * as React from "react";
import { Dialog } from "@base-ui/react/dialog";
import {
  Check,
  ChevronDown,
  ChevronUp,
  History,
  LayoutGrid,
  ListChecks,
  Loader2,
  PackagePlus,
  RotateCw,
  Search,
  SearchX,
  ShoppingCart,
  Smartphone,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { hapticSuccess, hapticTap } from "@/lib/haptics";
import { colorKey, perModelIssueText, type PerModelRules } from "@/lib/allocation";
import { normalizeModelText } from "@/lib/allocation-paste";
import { rankModels, summarizeBrands, type BrandedModel } from "@/lib/device-brands";
import { groupBySeries, shouldShowSeries, type SeriesSection } from "@/lib/device-series";
import { MAX_BREAKDOWN_ENTRIES, MAX_CUSTOM_MODEL_NAME } from "@/lib/schemas/cart";
import { useBackToClose } from "@/components/common/use-back-to-close";

import {
  allocationRowKey,
  modelsLabel,
  rowIssueText,
  rowLabel,
  setRowColor,
  setRowQty,
  type AllocationRow,
  type AllocationSummary,
} from "./allocation-rows";
import { ColorDot, ColorTag, PickColorChips } from "./ColorChoice";
import { ModelQtyStepper } from "./ModelQtyStepper";
import { useModelCatalog } from "./use-model-catalog";

/**
 * ModelPicker — "Which models do you need?", built for a shopkeeper picking
 * 5–100 phone models on a phone (installed app first), fast on desktop too.
 *
 * Phone: a full-height bottom sheet. Desktop: a large dialog with a brand
 * rail on the left. Same parts, same behaviour:
 *
 *   - Views across the top (rail on desktop): Chosen · Ordered before · All
 *     brands · Samsung · Apple · Vivo … with model counts and a badge for
 *     how many are already picked from each brand.
 *   - A long brand reads as SERIES sections (Galaxy S / A / M, iPhone 17 /
 *     16 …) with jump buttons — newest first — not a wall of 100 rows.
 *   - Every row has the shop's ADD → green stepper: pick several models
 *     without the list closing; adjust quantities right there.
 *   - Search filters the current view instantly (the whole list is on the
 *     device); when nothing matches here, matches from other brands show
 *     right below, and anything can still be added as typed.
 *   - Sticky footer: running total vs the MOQ/pack rule + Done. Phone back
 *     gesture closes the sheet (not the page).
 *
 * Edits apply live to the parent's rows — there is no draft to lose.
 */

type View =
  | { kind: "chosen" }
  | { kind: "usual" }
  | { kind: "all" }
  | { kind: "brand"; brand: string };

const viewKey = (v: View) => (v.kind === "brand" ? `b:${v.brand}` : v.kind);

interface ViewOption {
  view: View;
  label: string;
  count: number;
  /** Models already picked in this view. */
  picked: number;
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
}

/**
 * One list line: a master model, or the buyer's own typed name. In the
 * "Chosen" view a line is one chosen ROW, so it also carries that row's
 * colour (`color` set, possibly null) — elsewhere `color` is absent and a
 * model sold by colour shows all its colours.
 */
interface Item {
  key: string;
  name: string;
  brand: string | null;
  model: BrandedModel | null;
  color?: string | null;
}

const modelItem = (m: BrandedModel): Item => ({ key: m.id, name: m.name, brand: m.brand, model: m });

export interface ModelPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productId: string;
  value: AllocationRow[];
  onChange: (rows: AllocationRow[]) => void;
  rules: PerModelRules;
  summary: AllocationSummary;
  disabled?: boolean;
  /**
   * Replaces the footer's Done button — e.g. "Add 60 to cart" when the
   * picker IS the whole buy flow (a listing card's ADD). Omitted: Done.
   */
  action?: { label: string; onClick: () => void; disabled?: boolean; pending?: boolean };
}

export function ModelPicker({
  open,
  onOpenChange,
  productId,
  value,
  onChange,
  rules,
  summary,
  disabled = false,
  action,
}: ModelPickerProps) {
  const catalog = useModelCatalog(productId, open);
  const data = catalog.status === "ready" ? catalog.data : null;

  const [view, setView] = React.useState<View | null>(null);
  const [query, setQuery] = React.useState("");
  const [activeSeries, setActiveSeries] = React.useState<string | null>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const titleRef = React.useRef<HTMLHeadingElement>(null);

  useBackToClose(open, () => onOpenChange(false));

  // ---- derived catalogue --------------------------------------------------
  const models = React.useMemo(() => data?.models ?? [], [data]);
  const byId = React.useMemo(() => new Map(models.map((m) => [m.id, m] as const)), [models]);
  const brands = React.useMemo(() => summarizeBrands(models), [models]);
  const usual = React.useMemo(
    () => (data?.usual ?? []).map((id) => byId.get(id)).filter((m): m is BrandedModel => Boolean(m)),
    [data, byId],
  );

  const colorsById = React.useMemo(() => data?.colors ?? {}, [data]);
  const qtyByKey = React.useMemo(() => new Map(value.map((r) => [allocationRowKey(r), r.qty] as const)), [value]);
  const pickedIds = React.useMemo(() => new Set(value.flatMap((r) => (r.modelId ? [r.modelId] : []))), [value]);
  // Models sold by colour whose colours are showing (ADD tapped, none picked yet).
  const [openColors, setOpenColors] = React.useState<ReadonlySet<string>>(() => new Set());
  const pickedByBrand = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of value) {
      const b = r.modelId ? byId.get(r.modelId)?.brand : undefined;
      if (b) counts.set(b, (counts.get(b) ?? 0) + 1);
    }
    return counts;
  }, [value, byId]);

  // Until the buyer picks a view: the brand the product is for → their
  // usual models → the first brand. Their own choice sticks for the visit.
  const current: View = React.useMemo(() => {
    if (view) return view;
    const first = brands[0]?.label;
    if (data?.preferred) return { kind: "brand", brand: data.preferred };
    if (usual.length > 0) return { kind: "usual" };
    if (brands.length > 1 && first) return { kind: "brand", brand: first };
    return { kind: "all" };
  }, [view, data, brands, usual]);
  const preferBrands = React.useMemo(() => {
    const out: string[] = [];
    if (current.kind === "brand") out.push(current.brand);
    if (data?.preferred && !out.includes(data.preferred)) out.push(data.preferred);
    return out;
  }, [current, data]);
  const showBrands = brands.length > 1;

  const options: ViewOption[] = React.useMemo(() => {
    const opts: ViewOption[] = [];
    if (value.length > 0) {
      opts.push({ view: { kind: "chosen" }, label: "Chosen", count: value.length, picked: 0, icon: ListChecks });
    }
    if (usual.length > 0) {
      opts.push({
        view: { kind: "usual" },
        label: "Ordered before",
        count: usual.length,
        picked: usual.filter((m) => pickedIds.has(m.id)).length,
        icon: History,
      });
    }
    if (showBrands) {
      opts.push({ view: { kind: "all" }, label: "All brands", count: models.length, picked: 0, icon: LayoutGrid });
      for (const b of brands) {
        opts.push({ view: { kind: "brand", brand: b.label }, label: b.label, count: b.count, picked: pickedByBrand.get(b.label) ?? 0 });
      }
    }
    return opts;
  }, [value.length, usual, showBrands, models.length, brands, pickedByBrand, pickedIds]);

  // ---- the list -------------------------------------------------------------
  const q = query.trim();
  const inView: Item[] = React.useMemo(() => {
    switch (current.kind) {
      case "chosen":
        return value.map((r) => {
          const m = r.modelId ? byId.get(r.modelId) : undefined;
          return { key: allocationRowKey(r), name: r.name, brand: m?.brand ?? null, model: m ?? null, color: r.color ?? null };
        });
      case "usual":
        return usual.map(modelItem);
      case "brand":
        return models.filter((m) => m.brand === current.brand).map(modelItem);
      default:
        return models.map(modelItem);
    }
  }, [current, value, byId, usual, models]);

  const matches: Item[] = React.useMemo(() => {
    if (!q) return inView;
    if (current.kind === "chosen") {
      const n = normalizeModelText(q);
      return inView.filter((it) => normalizeModelText(rowLabel(it)).includes(n));
    }
    const ranked = rankModels(
      inView.map((it) => it.model!),
      { query: q, preferBrands },
    );
    return ranked.map(modelItem);
  }, [q, inView, current.kind, preferBrands]);

  // Nothing here? Show what other brands have, right below — no extra tap.
  const elsewhere: Item[] = React.useMemo(() => {
    if (!q || matches.length > 0 || current.kind === "all") return [];
    return rankModels(models, { query: q, preferBrands }).slice(0, 40).map(modelItem);
  }, [q, matches.length, current.kind, models, preferBrands]);

  // Free text: the master list is never complete.
  const typedName = q.replace(/\s+/g, " ").slice(0, MAX_CUSTOM_MODEL_NAME);
  const typedNorm = normalizeModelText(typedName);
  const typedKey = `custom:${typedNorm}`;
  const typedIsMaster = typedNorm !== "" && models.some((m) => normalizeModelText(m.name) === typedNorm);
  const typedTaken = value.some((r) => normalizeModelText(r.name) === typedNorm) && !qtyByKey.has(typedKey);
  const showTyped = Boolean(data) && typedNorm !== "" && !typedIsMaster && !typedTaken && current.kind !== "chosen";

  const sections: SeriesSection<Item & { brand: string }>[] | null = React.useMemo(() => {
    if (q || current.kind !== "brand") return null;
    const s = groupBySeries(inView as (Item & { brand: string })[]);
    return shouldShowSeries(s, inView.length) ? s : null;
  }, [q, current.kind, inView]);

  const brandSections = React.useMemo(() => {
    if (q || current.kind !== "all" || !showBrands) return null;
    return brands.map((b) => ({ label: b.label, items: inView.filter((it) => it.brand === b.label) }));
  }, [q, current.kind, showBrands, brands, inView]);

  // ---- actions --------------------------------------------------------------
  const full = value.length >= MAX_BREAKDOWN_ENTRIES;

  function add(item: Item) {
    // A model sold by colour is added colour by colour: ADD shows its colours.
    if (item.model && item.color === undefined && (colorsById[item.model.id]?.length ?? 0) > 0) {
      hapticTap();
      setOpenColors((prev) => {
        const next = new Set(prev);
        if (next.has(item.key)) next.delete(item.key);
        else next.add(item.key);
        return next;
      });
      return;
    }
    if (disabled || full || qtyByKey.has(item.key)) return;
    const row: AllocationRow = item.model
      ? { modelId: item.model.id, name: item.model.name, qty: rules.min }
      : { modelId: null, custom: true, name: item.name, qty: rules.min };
    hapticSuccess();
    onChange([...value, row]);
  }

  function addColor(model: BrandedModel, color: string) {
    const key = allocationRowKey({ modelId: model.id, name: model.name, color });
    if (disabled || full || qtyByKey.has(key)) return;
    hapticSuccess();
    onChange([...value, { modelId: model.id, name: model.name, qty: rules.min, color }]);
  }

  function addTop() {
    const first = matches[0] ?? elsewhere[0];
    if (first && !qtyByKey.has(first.key)) add(first);
    else if (showTyped && !qtyByKey.has(typedKey)) add({ key: typedKey, name: typedName, brand: null, model: null });
    else return;
    setQuery("");
  }

  function choose(next: View) {
    hapticTap();
    setView(next);
    setActiveSeries(null);
    listRef.current?.scrollTo?.({ top: 0 });
  }

  // Series sections render eagerly (a brand is ≤ ~100 rows) so jump targets
  // sit exactly where they say; only the long "All brands" list renders lazily.
  function jumpTo(key: string) {
    hapticTap();
    const el = listRef.current?.querySelector<HTMLElement>(`[data-series="${CSS.escape(key)}"]`);
    if (!el || !listRef.current) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    listRef.current.scrollTo?.({ top: el.offsetTop, behavior: reduce ? "auto" : "smooth" });
    setActiveSeries(key);
  }

  // Highlight the series being read while scrolling.
  React.useEffect(() => {
    const list = listRef.current;
    if (!list || !sections) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        let active: string | null = null;
        for (const el of list.querySelectorAll<HTMLElement>("[data-series]")) {
          if (el.offsetTop <= list.scrollTop + 8) active = el.dataset.series ?? null;
        }
        setActiveSeries(active ?? sections[0]?.series.key ?? null);
      });
    };
    onScroll();
    list.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      list.removeEventListener("scroll", onScroll);
    };
  }, [sections]);

  // Keep the selected view's chip in sight (the row scrolls sideways).
  const chipsRef = React.useRef<HTMLDivElement>(null);
  const currentKey = viewKey(current);
  React.useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => {
      const row = chipsRef.current;
      const chip = row?.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!row || !chip) return;
      const left = chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2;
      row.scrollTo?.({ left: Math.max(0, left), behavior: "smooth" });
    });
    return () => cancelAnimationFrame(id);
  }, [currentKey, open, options.length]);

  const viewTitle =
    current.kind === "brand" ? current.brand : current.kind === "usual" ? "Ordered before" : current.kind === "chosen" ? "Chosen" : "All brands";

  // ---- render ---------------------------------------------------------------
  const row = (item: Item, showBrand: boolean) => {
    const colors = item.model ? colorsById[item.model.id] ?? [] : [];
    if (item.model && item.color === undefined && colors.length > 0) {
      const model = item.model;
      return (
        <ColorModelRow
          key={item.key}
          item={item}
          showBrand={showBrand}
          colors={colors}
          qtyOf={(c) => qtyByKey.get(allocationRowKey({ modelId: model.id, name: model.name, color: c })) ?? 0}
          open={openColors.has(item.key)}
          rules={rules}
          disabled={disabled}
          full={full}
          onToggle={() => add(item)}
          onAddColor={(c) => addColor(model, c)}
          onQty={(c, n) =>
            onChange(setRowQty(value, allocationRowKey({ modelId: model.id, name: model.name, color: c }), n))
          }
        />
      );
    }
    // A chosen row of a colour model that still has no colour (a pasted line,
    // or one from before the product was sold by colour): ask right here.
    const pick =
      item.model && item.color === null && colors.length > 0
        ? (c: string) => onChange(setRowColor(value, item.key, c))
        : undefined;
    const rowData = value.find((r) => allocationRowKey(r) === item.key);
    return (
      <PickerRow
        key={item.key}
        item={item}
        showBrand={showBrand}
        qty={qtyByKey.get(item.key) ?? 0}
        issueOverride={rowData && pick ? rowIssueText({ ...rowData, colors }, rules) : undefined}
        colors={pick ? colors : undefined}
        onPickColor={pick}
        rules={rules}
        disabled={disabled}
        full={full}
        onAdd={() => add(item)}
        onQty={(n) => onChange(setRowQty(value, item.key, n))}
      />
    );
  };

  return (
    <Dialog.Root open={open} onOpenChange={(o) => onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/40 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none supports-backdrop-filter:backdrop-blur-[2px]" />
        <Dialog.Popup
          initialFocus={(type) => (type === "touch" ? titleRef.current : searchRef.current)}
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden bg-popover text-popover-foreground shadow-2xl outline-none",
            // Phone: full-height bottom sheet.
            "inset-x-0 bottom-0 h-[94dvh] rounded-t-3xl transition-transform duration-300 ease-out data-ending-style:translate-y-full data-starting-style:translate-y-full",
            // Desktop: a large centred panel.
            "md:inset-auto md:top-1/2 md:left-1/2 md:h-[min(46rem,88vh)] md:w-[min(60rem,94vw)] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl md:border md:border-border md:transition-[opacity,scale] md:duration-200 md:data-ending-style:translate-y-[-50%] md:data-ending-style:scale-95 md:data-ending-style:opacity-0 md:data-starting-style:translate-y-[-50%] md:data-starting-style:scale-95 md:data-starting-style:opacity-0",
            "motion-reduce:transition-none",
          )}
        >
          {/* ---- Header ---- */}
          <div className="shrink-0 border-b border-border">
            <div aria-hidden className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-muted-foreground/25 md:hidden" />
            <div className="flex items-center gap-2 px-4 pt-2 pb-1 md:pt-4">
              <div className="min-w-0 flex-1">
                <Dialog.Title
                  ref={titleRef}
                  tabIndex={-1}
                  className="font-heading text-lg font-semibold leading-tight outline-none"
                >
                  Choose models
                </Dialog.Title>
                <Dialog.Description className="text-xs text-muted-foreground">
                  Tap ADD on every model you need. Change quantities right here.
                </Dialog.Description>
              </div>
              <Dialog.Close
                aria-label="Close"
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <X aria-hidden className="size-5" />
              </Dialog.Close>
            </div>

            <div className="flex min-h-0">
              {/* spacer matching the desktop rail so search lines up with the list */}
              <div className="hidden w-56 shrink-0 md:block" />
              <div className="min-w-0 flex-1 px-4 pb-3 md:pl-4">
                <div className="relative mt-1">
                  <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    ref={searchRef}
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addTop();
                      }
                    }}
                    disabled={disabled}
                    enterKeyHint="search"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    placeholder={current.kind === "brand" ? `Search ${current.brand} models…` : "Search any model… e.g. S23 Ultra"}
                    aria-label="Search models"
                    className="h-11 w-full rounded-xl border border-input bg-muted/40 pr-10 pl-10 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:bg-background focus-visible:ring-3 focus-visible:ring-ring/40 [&::-webkit-search-cancel-button]:hidden"
                  />
                  {query ? (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => {
                        setQuery("");
                        searchRef.current?.focus();
                      }}
                      className="absolute top-1/2 right-1.5 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <X aria-hidden className="size-4" />
                    </button>
                  ) : null}
                </div>

                {/* Phone: views as a swipeable row of chips */}
                {options.length > 1 ? (
                  <div
                    ref={chipsRef}
                    role="tablist"
                    aria-label="Show models"
                    className="relative -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] md:hidden [&::-webkit-scrollbar]:hidden"
                  >
                    {options.map((o) => (
                      <ViewChip key={viewKey(o.view)} option={o} active={viewKey(o.view) === viewKey(current)} onSelect={() => choose(o.view)} />
                    ))}
                  </div>
                ) : null}

                {/* Series jump buttons for a long brand */}
                {sections ? (
                  <div
                    aria-label={`Jump to a ${viewTitle} series`}
                    role="group"
                    className="-mx-4 mt-2.5 flex items-center gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  >
                    <span className="shrink-0 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Series</span>
                    {sections.map((s) => (
                      <button
                        key={s.series.key}
                        type="button"
                        aria-pressed={activeSeries === s.series.key}
                        onClick={() => jumpTo(s.series.key)}
                        className={cn(
                          "inline-flex h-8 min-w-8 shrink-0 items-center justify-center rounded-lg px-2.5 text-[13px] font-semibold tabular-nums outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                          activeSeries === s.series.key
                            ? "bg-foreground text-background"
                            : "bg-muted text-foreground hover:bg-muted/70",
                        )}
                      >
                        {s.series.short}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {/* ---- Body: rail (desktop) + list ---- */}
          <div className="flex min-h-0 flex-1">
            {options.length > 1 ? (
              <nav aria-label="Show models" className="hidden w-56 shrink-0 flex-col gap-0.5 overflow-y-auto overscroll-contain border-r border-border p-2 md:flex">
                {options.map((o, i) => (
                  <React.Fragment key={viewKey(o.view)}>
                    {o.view.kind === "brand" && options[i - 1]?.view.kind !== "brand" ? (
                      <p className="mt-2 mb-1 px-2.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Brands</p>
                    ) : null}
                    <RailItem option={o} active={viewKey(o.view) === viewKey(current)} onSelect={() => choose(o.view)} />
                  </React.Fragment>
                ))}
              </nav>
            ) : null}

            <div
              ref={listRef}
              aria-label={`${viewTitle} models`}
              className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
            >
              {catalog.status === "loading" ? (
                <ListSkeleton />
              ) : catalog.status === "error" ? (
                <StateBlock icon={Smartphone} title="Couldn't load the models" body={catalog.error}>
                  <Button variant="outline" onClick={catalog.retry} className="h-10 gap-1.5 px-4">
                    <RotateCw aria-hidden className="size-4" /> Try again
                  </Button>
                </StateBlock>
              ) : sections ? (
                sections.map((s) => (
                  <section key={s.series.key} data-series={s.series.key}>
                    <SectionHeader label={s.series.label} count={s.models.length} />
                    <ul>{s.models.map((it) => row(it, false))}</ul>
                  </section>
                ))
              ) : brandSections ? (
                brandSections.map((b) => (
                  <section key={b.label} className="[content-visibility:auto] [contain-intrinsic-size:auto_600px]">
                    <SectionHeader label={b.label} count={b.items.length} />
                    <ul>{b.items.map((it) => row(it, false))}</ul>
                  </section>
                ))
              ) : (
                <>
                  {matches.length > 0 ? (
                    <ul>{matches.map((it) => row(it, current.kind !== "brand"))}</ul>
                  ) : current.kind === "chosen" && !q ? (
                    <StateBlock icon={ListChecks} title="Nothing chosen yet" body="Pick a brand and tap ADD on the models you need." />
                  ) : (
                    <StateBlock
                      icon={SearchX}
                      title={q ? `No ${current.kind === "brand" ? `${current.brand} ` : ""}model matches “${q}”` : "No models here"}
                      body={elsewhere.length > 0 ? "Found in other brands — just below." : showTyped ? "Add it as you typed it — the shop will see your words." : "Try a shorter name, like “S23” or “Note 13”."}
                      compact={elsewhere.length > 0 || showTyped}
                    />
                  )}
                  {elsewhere.length > 0 ? (
                    <>
                      <SectionHeader label="In other brands" count={elsewhere.length} />
                      <ul>{elsewhere.map((it) => row(it, true))}</ul>
                    </>
                  ) : null}
                  {showTyped && (matches.length === 0 && elsewhere.length === 0 || qtyByKey.has(typedKey)) ? (
                    <ul className="border-t border-dashed border-border">
                      {row({ key: typedKey, name: typedName, brand: null, model: null }, false)}
                    </ul>
                  ) : showTyped ? (
                    // Real matches exist: the typed line is only a quiet way out.
                    <div className="px-4 py-4 text-center text-sm text-muted-foreground">
                      Not listed?{" "}
                      <button
                        type="button"
                        disabled={disabled || full}
                        onClick={() => add({ key: typedKey, name: typedName, brand: null, model: null })}
                        className="font-semibold text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
                      >
                        Add “{typedName}” as you typed it
                      </button>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </div>

          {/* ---- Footer ---- */}
          <div className="flex shrink-0 items-center gap-3 border-t border-border bg-popover px-4 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
            <button
              type="button"
              disabled={value.length === 0}
              onClick={() => choose({ kind: "chosen" })}
              className="min-w-0 flex-1 rounded-lg text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default"
              aria-label={`${modelsLabel(summary.models)}, ${summary.pcs} pieces. ${summary.hint}. Show chosen models`}
            >
              <span className="block text-sm font-semibold tabular-nums">
                {modelsLabel(summary.models)} · {summary.pcs} pcs
              </span>
              <span
                className={cn(
                  "block truncate text-xs",
                  summary.tone === "ok" && "text-success",
                  summary.tone === "warn" && "text-amber-700 dark:text-amber-300",
                  summary.tone === "error" && "text-destructive",
                  summary.tone === "idle" && "text-muted-foreground",
                )}
              >
                {full ? `A list can hold at most ${MAX_BREAKDOWN_ENTRIES} models` : summary.hint}
              </span>
            </button>
            {action ? (
              <Button
                onClick={action.onClick}
                disabled={action.disabled || action.pending}
                aria-busy={action.pending || undefined}
                className="h-11 shrink-0 gap-1.5 rounded-xl px-5 text-[15px]"
              >
                {action.pending ? (
                  <Loader2 aria-hidden className="size-4.5 animate-spin" />
                ) : (
                  <ShoppingCart aria-hidden className="size-4.5" />
                )}
                {action.label}
              </Button>
            ) : (
              <Button onClick={() => onOpenChange(false)} className="h-11 shrink-0 gap-1.5 rounded-xl px-6 text-[15px]">
                <Check aria-hidden className="size-4.5" /> Done
              </Button>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* ------------------------------------------------------------------ */

function PickerRow({
  item,
  showBrand,
  qty,
  issueOverride,
  colors,
  onPickColor,
  rules,
  disabled,
  full,
  onAdd,
  onQty,
}: {
  item: Item;
  showBrand: boolean;
  qty: number;
  /** The row's own problem when it is more than the pack rule (no colour yet). */
  issueOverride?: string | null;
  /** Colours to pick from, when this chosen row still needs one. */
  colors?: readonly string[];
  onPickColor?: (color: string) => void;
  rules: PerModelRules;
  disabled: boolean;
  full: boolean;
  onAdd: () => void;
  onQty: (qty: number) => void;
}) {
  const chosen = qty > 0;
  const issue = chosen ? (issueOverride !== undefined ? issueOverride : perModelIssueText(qty, rules)) : null;
  const label = rowLabel(item);
  const custom = !item.model;
  const issueId = issue ? `pick-issue-${item.key.replace(/[^\p{L}\p{N}_-]+/gu, "-")}` : undefined;
  return (
    <li
      className={cn(
        "flex min-h-14 items-center gap-3 border-b border-border/60 px-4 py-2 transition-colors",
        chosen && "bg-primary/[0.06]",
      )}
    >
      <span aria-hidden className={cn("h-8 w-1 shrink-0 rounded-full", chosen ? "bg-primary" : "bg-transparent")} />
      <div className="min-w-0 flex-1">
        {/* Owner rule: never truncate a model name. */}
        <p className={cn("text-[15px] leading-snug [overflow-wrap:anywhere]", chosen && "font-semibold")}>
          {custom && !chosen ? <span className="text-muted-foreground">Add “</span> : null}
          {item.name}
          {custom && !chosen ? <span className="text-muted-foreground">”</span> : null}
          {item.color ? (
            <>
              {" "}
              <ColorTag color={item.color} className="align-middle text-[13px] font-normal text-muted-foreground" />
            </>
          ) : null}
        </p>
        {issue ? (
          <p id={issueId} className="mt-0.5 text-xs text-destructive">{issue}</p>
        ) : custom && !chosen ? (
          <p className="text-xs text-muted-foreground">Not in our list — added as you typed it</p>
        ) : showBrand && item.brand ? (
          <p className="text-xs text-muted-foreground">{item.brand}</p>
        ) : null}
        {colors && onPickColor ? (
          <PickColorChips model={item.name} colors={colors} onPick={onPickColor} disabled={disabled} className="mt-1.5" />
        ) : null}
      </div>
      {chosen ? (
        <ModelQtyStepper
          name={label}
          qty={qty}
          pack={rules.pack}
          onChange={onQty}
          disabled={disabled}
          invalid={Boolean(issue)}
          describedBy={issueId}
          variant="solid"
        />
      ) : (
        <button
          type="button"
          aria-label={`Add ${label}`}
          disabled={disabled || full}
          onClick={onAdd}
          className="inline-flex h-9 min-w-[4.5rem] shrink-0 items-center justify-center gap-1 rounded-lg border border-primary bg-primary/[0.06] px-3 text-[13px] font-bold tracking-wide text-primary outline-none transition-[background-color,transform] duration-150 hover:bg-primary/10 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 disabled:opacity-50 md:h-8"
        >
          {custom ? <PackagePlus aria-hidden className="size-3.5" /> : null}
          ADD
        </button>
      )}
    </li>
  );
}

/**
 * A model sold by colour (camera rings): the model line, and under it one
 * line per colour with its own ADD → stepper. ADD on the model line shows
 * the colours; once any colour is picked they stay open.
 */
function ColorModelRow({
  item,
  showBrand,
  colors,
  qtyOf,
  open,
  rules,
  disabled,
  full,
  onToggle,
  onAddColor,
  onQty,
}: {
  item: Item;
  showBrand: boolean;
  colors: readonly string[];
  qtyOf: (color: string) => number;
  open: boolean;
  rules: PerModelRules;
  disabled: boolean;
  full: boolean;
  onToggle: () => void;
  onAddColor: (color: string) => void;
  onQty: (color: string, qty: number) => void;
}) {
  const picked = colors.filter((c) => qtyOf(c) > 0).length;
  const expanded = open || picked > 0;
  const listId = `colors-${item.key.replace(/[^\p{L}\p{N}_-]+/gu, "-")}`;
  return (
    <li className={cn("border-b border-border/60 transition-colors", picked > 0 && "bg-primary/[0.06]")}>
      <div className="flex min-h-14 items-center gap-3 px-4 py-2">
        <span aria-hidden className={cn("h-8 w-1 shrink-0 rounded-full", picked > 0 ? "bg-primary" : "bg-transparent")} />
        <div className="min-w-0 flex-1">
          <p className={cn("text-[15px] leading-snug [overflow-wrap:anywhere]", picked > 0 && "font-semibold")}>{item.name}</p>
          <p className="text-xs text-muted-foreground">
            {showBrand && item.brand ? `${item.brand} · ` : ""}
            {picked > 0 ? `${picked} of ${colors.length} colours chosen` : `${colors.length} ${colors.length === 1 ? "colour" : "colours"}`}
          </p>
        </div>
        {picked > 0 ? null : (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={listId}
            aria-label={expanded ? `Hide colours for ${item.name}` : `Add ${item.name} — choose colours`}
            disabled={disabled}
            onClick={onToggle}
            className={cn(
              "inline-flex h-9 min-w-[4.5rem] shrink-0 items-center justify-center gap-1 rounded-lg border px-3 text-[13px] font-bold tracking-wide outline-none transition-[background-color,transform] duration-150 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 disabled:opacity-50 md:h-8",
              expanded
                ? "border-border bg-muted text-foreground hover:bg-muted/70"
                : "border-primary bg-primary/[0.06] text-primary hover:bg-primary/10",
            )}
          >
            {expanded ? "HIDE" : "ADD"}
            {expanded ? <ChevronUp aria-hidden className="size-3.5" /> : <ChevronDown aria-hidden className="size-3.5" />}
          </button>
        )}
      </div>
      {expanded ? (
        <ul id={listId} aria-label={`${item.name} colours`} className="pb-1.5">
          {colors.map((c) => {
            const qty = qtyOf(c);
            const issue = qty > 0 ? perModelIssueText(qty, rules) : null;
            const name = `${item.name} ${c}`;
            const issueId = issue ? `${listId}-${colorKey(c).replace(/[^\p{L}\p{N}_-]+/gu, "-")}-issue` : undefined;
            return (
              <li key={c} className="flex min-h-12 items-center gap-2.5 py-1 pr-4 pl-12">
                <ColorDot color={c} className="size-4" />
                <div className="min-w-0 flex-1">
                  <p className={cn("text-[14px] leading-snug", qty > 0 && "font-semibold")}>{c}</p>
                  {issue ? <p id={issueId} className="text-xs text-destructive">{issue}</p> : null}
                </div>
                {qty > 0 ? (
                  <ModelQtyStepper
                    name={name}
                    qty={qty}
                    pack={rules.pack}
                    onChange={(n) => onQty(c, n)}
                    disabled={disabled}
                    invalid={Boolean(issue)}
                    describedBy={issueId}
                    variant="solid"
                  />
                ) : (
                  <button
                    type="button"
                    aria-label={`Add ${name}`}
                    disabled={disabled || full}
                    onClick={() => onAddColor(c)}
                    className="inline-flex h-9 min-w-[4.5rem] shrink-0 items-center justify-center rounded-lg border border-primary bg-primary/[0.06] px-3 text-[13px] font-bold tracking-wide text-primary outline-none transition-[background-color,transform] duration-150 hover:bg-primary/10 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 disabled:opacity-50 md:h-8"
                  >
                    ADD
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </li>
  );
}

function SectionHeader({ label, count }: { label: string; count: number }) {
  return (
    <div className="sticky top-0 z-10 flex items-baseline justify-between gap-2 border-b border-border bg-muted/95 px-4 py-1.5 backdrop-blur supports-backdrop-filter:bg-muted/80">
      <h3 className="text-[13px] font-semibold">{label}</h3>
      <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
    </div>
  );
}

function Badge({ n, active }: { n: number; active: boolean }) {
  return (
    <span
      aria-label={`${n} picked`}
      className={cn(
        "inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums",
        active ? "bg-primary-foreground text-primary" : "bg-primary text-primary-foreground",
      )}
    >
      {n}
    </span>
  );
}

function ViewChip({ option, active, onSelect }: { option: ViewOption; active: boolean; onSelect: () => void }) {
  const Icon = option.icon;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onSelect}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
        active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-foreground active:bg-muted",
      )}
    >
      {Icon ? <Icon aria-hidden className="size-4" /> : null}
      {option.label}
      {option.view.kind === "chosen" ? (
        <Badge n={option.count} active={active} />
      ) : (
        <>
          <span className={cn("text-xs tabular-nums", active ? "text-primary-foreground/75" : "text-muted-foreground")}>{option.count}</span>
          {option.picked > 0 ? <Badge n={option.picked} active={active} /> : null}
        </>
      )}
    </button>
  );
}

function RailItem({ option, active, onSelect }: { option: ViewOption; active: boolean; onSelect: () => void }) {
  const Icon = option.icon;
  return (
    <button
      type="button"
      aria-current={active ? "true" : undefined}
      onClick={onSelect}
      className={cn(
        "flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
        active ? "bg-primary/10 font-semibold text-primary" : "text-foreground hover:bg-muted",
      )}
    >
      {Icon ? <Icon aria-hidden className="size-4 shrink-0" /> : null}
      <span className="min-w-0 flex-1 truncate">{option.label}</span>
      {option.picked > 0 || option.view.kind === "chosen" ? (
        <Badge n={option.view.kind === "chosen" ? option.count : option.picked} active={false} />
      ) : null}
      {option.view.kind !== "chosen" ? (
        <span className="text-xs text-muted-foreground tabular-nums">{option.count}</span>
      ) : null}
    </button>
  );
}

function StateBlock({
  icon: Icon,
  title,
  body,
  compact = false,
  children,
}: {
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  title: string;
  body?: string;
  compact?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-2 px-6 text-center", compact ? "py-6" : "py-16")}>
      <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
        <Icon aria-hidden className="size-6" />
      </span>
      <p className="text-[15px] font-semibold">{title}</p>
      {body ? <p className="max-w-xs text-sm text-muted-foreground">{body}</p> : null}
      {children}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading models">
      {Array.from({ length: 9 }, (_, i) => (
        <div key={i} className="flex min-h-14 items-center gap-3 border-b border-border/60 px-4 py-2">
          <span className="w-1" />
          <Skeleton className="h-4 flex-1" style={{ maxWidth: `${55 + ((i * 17) % 35)}%` }} />
          <Skeleton className="h-9 w-[4.5rem] rounded-lg md:h-8" />
        </div>
      ))}
    </div>
  );
}
