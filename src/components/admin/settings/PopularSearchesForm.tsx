"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { GripVertical, Plus, TrendingUp, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { savePopularSearchesAction } from "@/server/actions/store-settings";
import { MAX_POPULAR, POPULAR_MAX_LEN } from "@/lib/search-popular";

/**
 * Settings › Search. The team types the words shops look for most —
 * "Airpods", "PC 245", "boAt" — and they appear as tap-to-search chips the
 * moment a shop opens search. Order matters: first chip = first shown, so
 * ↑ / ↓ move a chip. Saved without a release.
 */
export function PopularSearchesForm({ initial }: { initial: string[] }) {
  const router = useRouter();
  const [terms, setTerms] = React.useState<string[]>(initial);
  const [draft, setDraft] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const dirty = JSON.stringify(terms) !== JSON.stringify(initial);

  function add() {
    const t = draft.replace(/\s+/g, " ").trim();
    if (!t) return;
    if (terms.some((x) => x.toLowerCase() === t.toLowerCase())) {
      toast.error(`"${t}" is already in the list.`);
      return;
    }
    if (terms.length >= MAX_POPULAR) {
      toast.error(`Up to ${MAX_POPULAR} popular searches.`);
      return;
    }
    setTerms([...terms, t]);
    setDraft("");
  }

  function move(i: number, by: -1 | 1) {
    const j = i + by;
    if (j < 0 || j >= terms.length) return;
    const next = [...terms];
    [next[i], next[j]] = [next[j], next[i]];
    setTerms(next);
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    const res = await savePopularSearchesAction({ terms });
    setSaving(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Popular searches saved. Shops see them within a minute.");
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row">
        <div className="min-w-0 flex-1 space-y-3">
          {terms.length === 0 ? (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              No popular searches yet. Add the words shops ask for most.
            </p>
          ) : (
            <ol className="space-y-2">
              {terms.map((t, i) => (
                <li key={t} className="flex items-center gap-2 rounded-lg border bg-background px-2 py-1.5">
                  <GripVertical aria-hidden className="size-4 shrink-0 text-muted-foreground/60" />
                  <span className="min-w-0 flex-1 truncate text-sm">{t}</span>
                  <div className="flex shrink-0 items-center">
                    <button
                      type="button"
                      onClick={() => move(i, -1)}
                      disabled={i === 0}
                      aria-label={`Move ${t} up`}
                      className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-30"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => move(i, 1)}
                      disabled={i === terms.length - 1}
                      aria-label={`Move ${t} down`}
                      className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-30"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => setTerms(terms.filter((x) => x !== t))}
                      aria-label={`Remove ${t}`}
                      className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          )}
          <div className="flex gap-2">
            <Input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  add();
                }
              }}
              placeholder="Add a search, e.g. Airpods"
              maxLength={POPULAR_MAX_LEN}
            />
            <Button type="button" variant="outline" onClick={add} disabled={!draft.trim()}>
              <Plus className="size-4" /> Add
            </Button>
          </div>
        </div>

        {/* Live preview: what a shop sees when it opens search. */}
        <figure className="w-full shrink-0 rounded-xl border bg-muted/30 p-3 sm:w-64" aria-label="Preview">
          <figcaption className="mb-2 text-[11px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
            Shops see
          </figcaption>
          <div className="rounded-lg bg-background p-3 shadow-xs">
            <div className="mb-3 h-8 rounded-full bg-muted" aria-hidden />
            <p className="mb-2 text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
              Popular searches
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(terms.length ? terms : ["Airpods", "Neckband", "Power bank"]).slice(0, 8).map((t) => (
                <span
                  key={t}
                  className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary/8 px-2.5 py-1 text-xs ring-1 ring-primary/20"
                >
                  <TrendingUp aria-hidden className="size-3 shrink-0 text-primary" />
                  <span className="truncate">{t}</span>
                </span>
              ))}
            </div>
          </div>
        </figure>
      </div>

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {terms.length} of {MAX_POPULAR}. Search also forgives spelling mistakes and spaces.
        </p>
        <Button onClick={save} disabled={!dirty || saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </div>
  );
}
