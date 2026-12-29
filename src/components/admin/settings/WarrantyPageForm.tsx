"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Check, ExternalLink, Film, Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { saveWarrantyPageAction } from "@/server/actions/store-settings";
import {
  WARRANTY_INTRO_MAX,
  WARRANTY_MAX_STEPS,
  WARRANTY_MAX_VIDEOS,
  WARRANTY_STEP_BODY_MAX,
  WARRANTY_STEP_HEADING_MAX,
  WARRANTY_TITLE_MAX,
  type WarrantyPage,
} from "@/lib/warranty";

export interface WarrantyReelOption {
  id: string;
  caption: string;
  posterUrl: string | null;
  active: boolean;
  durationSec: number | null;
}

const fieldClass =
  "w-full resize-y rounded-lg border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive dark:bg-input/30";

function duration(sec: number | null): string | null {
  if (!sec || sec <= 0) return null;
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

/**
 * Settings › Warranty page. The team writes the page in plain words — an
 * intro, a few numbered steps ("Send the faulty piece", "We check it in 2
 * days") — and ticks which Reels play on it. Saved without a release; shops
 * see changes within a minute. The page stays hidden until it is switched on.
 */
export function WarrantyPageForm({
  initial,
  reels,
  pageUrl,
}: {
  initial: WarrantyPage;
  reels: WarrantyReelOption[];
  /** Absolute storefront URL of the page (admin runs on its own host). */
  pageUrl: string;
}) {
  const router = useRouter();
  const [page, setPage] = React.useState<WarrantyPage>(initial);
  const [saving, setSaving] = React.useState(false);
  const dirty = JSON.stringify(page) !== JSON.stringify(initial);
  const set = <K extends keyof WarrantyPage>(k: K, v: WarrantyPage[K]) => setPage((p) => ({ ...p, [k]: v }));

  const reelById = new Map(reels.map((r) => [r.id, r]));
  const chosen = page.reelIds.filter((id) => reelById.has(id));
  const empty = !page.intro.trim() && page.steps.length === 0 && chosen.length === 0;

  function moveStep(i: number, by: -1 | 1) {
    const j = i + by;
    if (j < 0 || j >= page.steps.length) return;
    const next = [...page.steps];
    [next[i], next[j]] = [next[j], next[i]];
    set("steps", next);
  }

  function toggleReel(id: string) {
    if (page.reelIds.includes(id)) {
      set("reelIds", page.reelIds.filter((x) => x !== id));
      return;
    }
    if (chosen.length >= WARRANTY_MAX_VIDEOS) {
      toast.error(`Up to ${WARRANTY_MAX_VIDEOS} videos.`);
      return;
    }
    set("reelIds", [...chosen, id]);
  }

  async function save() {
    if (saving) return;
    if (page.enabled && empty) {
      toast.error("Add an intro, a step or a video before switching the page on.");
      return;
    }
    setSaving(true);
    const res = await saveWarrantyPageAction({ ...page, reelIds: chosen });
    setSaving(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(page.enabled ? "Warranty page saved. Shops see it within a minute." : "Saved. The page stays hidden until you switch it on.");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      {/* On / off + product-page link */}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-start gap-3 rounded-lg border bg-background p-3">
          <Switch checked={page.enabled} onCheckedChange={(v) => set("enabled", v)} aria-label="Show the warranty page" />
          <span className="min-w-0">
            <span className="block text-sm font-medium">Show the page to shops</span>
            <span className="block text-xs text-muted-foreground">
              Off: the page is hidden and no link shows anywhere.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3 rounded-lg border bg-background p-3">
          <Switch
            checked={page.showOnProduct}
            onCheckedChange={(v) => set("showOnProduct", v)}
            aria-label="Link it from every product page"
          />
          <span className="min-w-0">
            <span className="block text-sm font-medium">Link it from every product page</span>
            <span className="block text-xs text-muted-foreground">A small “Warranty and replacement” row under the description.</span>
          </span>
        </label>
      </div>

      {/* Title + intro */}
      <div className="space-y-3">
        <div className="space-y-1.5">
          <label htmlFor="wp-title" className="text-sm font-medium">Page title</label>
          <Input
            id="wp-title"
            value={page.title}
            maxLength={WARRANTY_TITLE_MAX}
            onChange={(e) => set("title", e.target.value)}
            placeholder="Warranty and replacement"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="wp-intro" className="text-sm font-medium">Intro</label>
          <textarea
            id="wp-intro"
            rows={3}
            value={page.intro}
            maxLength={WARRANTY_INTRO_MAX}
            onChange={(e) => set("intro", e.target.value)}
            placeholder="A line or two for shops: what is covered and how quickly you replace."
            className={fieldClass}
          />
          <p className="text-xs text-muted-foreground">{page.intro.length}/{WARRANTY_INTRO_MAX}</p>
        </div>
      </div>

      {/* Steps */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-medium">Steps or points</p>
            <p className="text-xs text-muted-foreground">Shown as numbered cards, in this order. E.g. which brands are covered, how to send a piece, how long it takes.</p>
          </div>
        </div>
        {page.steps.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">No steps yet.</p>
        ) : (
          <ol className="space-y-3">
            {page.steps.map((step, i) => (
              <li key={i} className="rounded-lg border bg-background p-3">
                <div className="flex items-center gap-2">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{i + 1}</span>
                  <Input
                    value={step.heading}
                    maxLength={WARRANTY_STEP_HEADING_MAX}
                    aria-label={`Step ${i + 1} heading`}
                    placeholder="Heading, e.g. Send the faulty piece"
                    onChange={(e) => set("steps", page.steps.map((s, k) => (k === i ? { ...s, heading: e.target.value } : s)))}
                  />
                  <div className="flex shrink-0 items-center">
                    <button type="button" onClick={() => moveStep(i, -1)} disabled={i === 0} aria-label={`Move step ${i + 1} up`} className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-30">
                      <ArrowUp className="size-4" />
                    </button>
                    <button type="button" onClick={() => moveStep(i, 1)} disabled={i === page.steps.length - 1} aria-label={`Move step ${i + 1} down`} className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-30">
                      <ArrowDown className="size-4" />
                    </button>
                    <button type="button" onClick={() => set("steps", page.steps.filter((_, k) => k !== i))} aria-label={`Remove step ${i + 1}`} className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
                      <X className="size-4" />
                    </button>
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={step.body}
                  maxLength={WARRANTY_STEP_BODY_MAX}
                  aria-label={`Step ${i + 1} details`}
                  placeholder="Details (optional). Line breaks are kept."
                  onChange={(e) => set("steps", page.steps.map((s, k) => (k === i ? { ...s, body: e.target.value } : s)))}
                  className={`${fieldClass} mt-2`}
                />
              </li>
            ))}
          </ol>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page.steps.length >= WARRANTY_MAX_STEPS}
          onClick={() => set("steps", [...page.steps, { heading: "", body: "" }])}
        >
          <Plus className="size-4" /> Add a step
        </Button>
      </div>

      {/* Videos */}
      <div className="space-y-3">
        <div>
          <p className="text-sm font-medium">Videos <span className="font-normal text-muted-foreground">({chosen.length}/{WARRANTY_MAX_VIDEOS})</span></p>
          <p className="text-xs text-muted-foreground">Tick the Reels to play on the page; they play in the order you tick them. Upload new ones in Reels.</p>
        </div>
        {reels.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            No Reels yet. <Link href="/admin/reels" className="font-medium text-primary underline-offset-4 hover:underline">Upload one in Reels</Link>.
          </p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {reels.map((r) => {
              const pos = chosen.indexOf(r.id);
              const on = pos >= 0;
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => toggleReel(r.id)}
                    aria-pressed={on}
                    className={`flex w-full items-center gap-3 rounded-lg border p-2 text-left transition-colors ${on ? "border-primary bg-primary/5" : "bg-background hover:bg-muted/60"}`}
                  >
                    <span className="relative grid h-16 w-12 shrink-0 place-items-center overflow-hidden rounded-md bg-muted">
                      {r.posterUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={r.posterUrl} alt="" className="size-full object-cover" loading="lazy" />
                      ) : (
                        <Film aria-hidden className="size-5 text-muted-foreground" />
                      )}
                      {on ? (
                        <span className="absolute inset-0 grid place-items-center bg-primary/70 text-sm font-semibold text-primary-foreground">{pos + 1}</span>
                      ) : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-sm">{r.caption || "Untitled reel"}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {[duration(r.durationSec), r.active ? null : "Hidden in Reels"].filter(Boolean).join(" · ") || "\u00a0"}
                      </span>
                    </span>
                    {on ? <Check aria-hidden className="size-4 shrink-0 text-primary" /> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t pt-4">
        <Button type="button" onClick={save} disabled={!dirty || saving}>
          {saving ? "Saving…" : "Save warranty page"}
        </Button>
        {initial.enabled ? (
          <a
            href={pageUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Open the page <ExternalLink className="size-3.5" />
          </a>
        ) : (
          <span className="text-xs text-muted-foreground">Switch it on and save to see the page.</span>
        )}
      </div>
    </div>
  );
}
