"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2Icon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseRupees } from "@/lib/money";
import { saveSitePricesAction } from "@/server/actions/site-prices";
import type { SitePriceView } from "@/server/services/site-prices";

type Draft = Record<string, string>; // key: "p" or variant id → rupee text

function toText(paise: number | null): string {
  if (paise == null) return "";
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
}

function initialDraft(site: SitePriceView): Draft {
  const d: Draft = { p: toText(site.productPricePaise) };
  for (const v of site.variants) d[v.variantId] = toText(v.pricePaise);
  return d;
}

/** Rupee text → paise, null for empty/"-", or an error message. */
function readPrice(text: string): { paise: number | null } | { error: string } {
  const t = text.trim();
  if (t === "" || t === "-") return { paise: null };
  const paise = parseRupees(t);
  if (paise === null) return { error: "Enter an amount in rupees, like 960." };
  if (paise <= 0) return { error: "Must be more than ₹0. Leave empty to remove." };
  return { paise };
}

/**
 * Product edit page › "Prices on other sites": one rupee field per active
 * site (and per variant for a product with variants). Empty = no hand-set
 * price, so the site's general rule applies (shown as the hint).
 */
export function SitePricesEditor({ productId, sites }: { productId: string; sites: SitePriceView[] }) {
  if (sites.length === 0) return null;
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <div>
        <h2 className="font-heading text-base font-semibold">Prices on other sites</h2>
        <p className="text-sm text-muted-foreground">
          Set a round price for each site. Leave a field empty to use the site&rsquo;s general rule.
        </p>
      </div>
      {sites.map((site) => (
        <SiteBlock key={site.gatewayId} productId={productId} site={site} />
      ))}
    </section>
  );
}

function SiteBlock({ productId, site }: { productId: string; site: SitePriceView }) {
  const router = useRouter();
  const [draft, setDraft] = React.useState<Draft>(() => initialDraft(site));
  const [saved, setSaved] = React.useState<Draft>(() => initialDraft(site));
  const [busy, setBusy] = React.useState(false);
  const isVariant = site.variants.length > 0;

  const fields = isVariant
    ? site.variants.map((v) => ({ key: v.variantId, label: `${v.label}`, sub: v.sku, hint: v.hint }))
    : [{ key: "p", label: `${site.name} price (₹)`, sub: null as string | null, hint: site.hint }];

  const errors: Record<string, string> = {};
  for (const f of fields) {
    const r = readPrice(draft[f.key] ?? "");
    if ("error" in r) errors[f.key] = r.error;
  }
  const changed = fields.filter((f) => (draft[f.key] ?? "").trim() !== (saved[f.key] ?? "").trim());
  const canSave = changed.length > 0 && Object.keys(errors).length === 0 && !busy;

  async function save() {
    const entries = changed.map((f) => {
      const r = readPrice(draft[f.key] ?? "") as { paise: number | null };
      return { productId, variantId: isVariant ? f.key : null, pricePaise: r.paise };
    });
    setBusy(true);
    try {
      const res = await saveSitePricesAction(site.gatewayId, entries);
      if (!res.ok) {
        toast.error("Couldn't save", { description: res.error });
        return;
      }
      setSaved({ ...draft });
      toast.success(`${site.name} price${entries.length === 1 ? "" : "s"} saved`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-border p-3">
      {isVariant ? <p className="text-sm font-medium">{site.name} price per variant (₹)</p> : null}
      <div className={isVariant ? "grid gap-3 sm:grid-cols-2" : "grid gap-3"}>
        {fields.map((f) => {
          const id = `sp-${site.gatewayId}-${f.key}`;
          const empty = (draft[f.key] ?? "").trim() === "";
          return (
            <div key={f.key} className="space-y-1">
              <label htmlFor={id} className="block text-sm">
                <span className="font-medium">{f.label}</span>
                {f.sub ? <span className="ml-1 text-xs text-muted-foreground">{f.sub}</span> : null}
              </label>
              <Input
                id={id}
                inputMode="decimal"
                autoComplete="off"
                placeholder="Not set"
                value={draft[f.key] ?? ""}
                aria-invalid={errors[f.key] ? true : undefined}
                onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && canSave) {
                    e.preventDefault();
                    void save();
                  }
                }}
                className="max-w-48 tabular-nums"
              />
              {errors[f.key] ? (
                <p className="text-xs text-destructive">{errors[f.key]}</p>
              ) : empty ? (
                <p className="text-xs text-muted-foreground">{f.hint}</p>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-3">
        <Button type="button" size="sm" onClick={save} disabled={!canSave}>
          {busy ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
          Save {site.name} price{fields.length === 1 ? "" : "s"}
        </Button>
        {changed.length > 0 && !busy ? (
          <span className="text-xs text-muted-foreground">
            {changed.length} unsaved change{changed.length === 1 ? "" : "s"}
          </span>
        ) : null}
      </div>
    </div>
  );
}
