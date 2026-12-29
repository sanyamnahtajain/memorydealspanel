"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";

import { saveGatewayAction } from "@/server/actions/gateways";
import { splitCities, type GatewayFormInput } from "@/lib/gateway/form";
import type { PriceRuleScope } from "@/lib/gateway/config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

/**
 * Settings › Sites › one site (gateway), e.g. Faridabad. Everything about the
 * site in one form: address, area cities, shop codes (each owned by a team
 * member), rate rules, switches and team. Saved with one button; the server
 * validates again (src/lib/gateway/form.ts) and resolves SKUs.
 */

export type Option = { id: string; name: string };

export type GatewayFormInitial = {
  name: string;
  slug: string;
  host: string;
  isActive: boolean;
  badgeLabel: string;
  notice: string;
  welcome: string;
  localCities: string[];
  entryCodes: { id: string; code: string; adminId: string | null; label: string | null }[];
  rules: { id: string; scope: PriceRuleScope; targetId: string | null; sku: string | null; targetLabel: string | null; kind: "pct" | "fixed"; value: number }[];
  roundToRupees: number;
  deliveryCharge: boolean;
  billingGroups: boolean;
  coupons: boolean;
  priceOffers: boolean;
  courierDetails: boolean;
  defaultAccessDays: number;
  teamAdminIds: string[];
};

const SCOPE_LABEL: Record<PriceRuleScope, string> = {
  all: "Every product",
  brand: "One brand",
  category: "One category",
  product: "One product (SKU)",
  variant: "One variant (SKU)",
};

const NONE = "__none__";

function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5 text-card-foreground shadow-xs">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {hint ? <p className="mt-0.5 text-sm text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

function SwitchRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </div>
  );
}

function OptionSelect({
  value,
  onChange,
  options,
  placeholder,
  label,
  allowNone,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  options: Option[];
  placeholder: string;
  label: string;
  allowNone?: string;
}) {
  const items = [
    ...(allowNone ? [{ value: NONE, label: allowNone }] : []),
    ...options.map((o) => ({ value: o.id, label: o.name })),
  ];
  return (
    <Select
      value={value ?? (allowNone ? NONE : null)}
      onValueChange={(v) => onChange(!v || v === NONE ? null : (v as string))}
      items={items}
    >
      <SelectTrigger aria-label={label} className="w-full">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {items.map((it) => (
          <SelectItem key={it.value} value={it.value}>
            {it.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function GatewayForm({
  id,
  initial,
  brands,
  categories,
  admins,
  codeOwners,
  shopCount,
}: {
  id: string | null;
  initial: GatewayFormInitial;
  brands: Option[];
  categories: Option[];
  /** Team members who can be limited to this site (owners excluded). */
  admins: Option[];
  /** Who can be "given out by" on a code: every active admin, Owners included. */
  codeOwners?: Option[];
  shopCount: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [f, setF] = React.useState(initial);
  const [citiesText, setCitiesText] = React.useState(initial.localCities.join(", "));
  const set = <K extends keyof GatewayFormInitial>(k: K, v: GatewayFormInitial[K]) => setF((p) => ({ ...p, [k]: v }));

  const scopeItems = (Object.keys(SCOPE_LABEL) as PriceRuleScope[]).map((s) => ({ value: s, label: SCOPE_LABEL[s] }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const payload: GatewayFormInput = {
      name: f.name,
      slug: f.slug,
      host: f.host,
      isActive: f.isActive,
      badgeLabel: f.badgeLabel,
      notice: f.notice,
      welcome: f.welcome,
      localCities: splitCities(citiesText),
      entryCodes: f.entryCodes,
      priceRules: f.rules.map((r) => ({
        id: r.id,
        scope: r.scope,
        targetId: r.scope === "brand" || r.scope === "category" ? r.targetId : null,
        sku: r.scope === "product" || r.scope === "variant" ? (r.sku ?? "").trim() || null : null,
        kind: r.kind,
        value: Number(r.value),
      })),
      roundToRupees: f.roundToRupees,
      deliveryCharge: f.deliveryCharge,
      billingGroups: f.billingGroups,
      coupons: f.coupons,
      priceOffers: f.priceOffers,
      courierDetails: f.courierDetails,
      defaultAccessDays: f.defaultAccessDays,
      teamAdminIds: f.teamAdminIds,
    };
    startTransition(async () => {
      try {
        const res = await saveGatewayAction(id, payload);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success("Site saved");
        if (!id) router.replace(`/admin/settings/sites/${res.id}`);
        else router.refresh();
      } catch {
        toast.error("Could not save the site. Please try again.");
      }
    });
  }

  return (
    <form onSubmit={submit} className="max-w-3xl space-y-6 pb-24">
      <Section title="The site" hint="Same catalogue and admin as the main site, with its own address and rules.">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="gw-name">Name</Label>
            <Input id="gw-name" value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="Faridabad" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gw-slug">Short key</Label>
            <Input id="gw-slug" value={f.slug} onChange={(e) => set("slug", e.target.value)} placeholder="fbd" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="gw-host">Web address</Label>
            <Input
              id="gw-host"
              value={f.host}
              onChange={(e) => set("host", e.target.value)}
              placeholder="fbd.thememorydeals.com"
              inputMode="url"
              autoCapitalize="none"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gw-badge">Badge on its shops</Label>
            <Input id="gw-badge" value={f.badgeLabel} onChange={(e) => set("badgeLabel", e.target.value)} placeholder="Local" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gw-days">Usual access days</Label>
            <Input
              id="gw-days"
              type="number"
              min={1}
              max={365}
              value={f.defaultAccessDays}
              onChange={(e) => set("defaultAccessDays", Number(e.target.value) || 30)}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="gw-notice">Notice for this site&apos;s shops (optional)</Label>
            <textarea
              id="gw-notice"
              value={f.notice}
              onChange={(e) => set("notice", e.target.value)}
              rows={3}
              maxLength={1000}
              placeholder="e.g. Prices are shown without GST. A GST invoice (18%) costs about 3-5% more — please confirm before ordering."
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-base shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm"
            />
            <p className="text-xs text-muted-foreground">Shown on product pages and in the cart, only to this site&apos;s shops.</p>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="gw-welcome">Welcome line on the code page (optional)</Label>
            <Input
              id="gw-welcome"
              value={f.welcome}
              onChange={(e) => set("welcome", e.target.value)}
              maxLength={120}
              placeholder="e.g. Faridabad's own wholesale store"
            />
            <p className="text-xs text-muted-foreground">Shown under &ldquo;Welcome, {f.name || "site name"}&rdquo; with your area cities, before a shop enters its code.</p>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="gw-cities">Area cities</Label>
            <textarea
              id="gw-cities"
              value={citiesText}
              onChange={(e) => setCitiesText(e.target.value)}
              rows={2}
              placeholder="Faridabad, Palwal, Ballabgarh, Ballabhgarh"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
            <p className="text-xs text-muted-foreground">
              Shops from these cities get the badge everywhere in admin, even if they signed up on the main site. Add each spelling.
            </p>
          </div>
        </div>
        <SwitchRow
          label="Site is open"
          hint="Off: the address stops taking new sign-ups. Its shops keep their own rates."
          checked={f.isActive}
          onChange={(v) => set("isActive", v)}
        />
        {id ? (
          <p className="text-sm text-muted-foreground">
            {shopCount} {shopCount === 1 ? "shop belongs" : "shops belong"} to this site.
          </p>
        ) : null}
      </Section>

      <Section
        title="Shop codes"
        hint="New shops must enter one of these on this site. Give each team member their own code: a shop that signs up with it is assigned to them."
      >
        {f.entryCodes.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
            No codes yet. Nobody new can sign up on this site until you add one.
          </p>
        ) : null}
        <ul className="space-y-3">
          {f.entryCodes.map((c, i) => (
            <li key={c.id} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <div className="space-y-1.5">
                <Label htmlFor={`code-${c.id}`}>Code</Label>
                <Input
                  id={`code-${c.id}`}
                  value={c.code}
                  onChange={(e) => {
                    const next = [...f.entryCodes];
                    next[i] = { ...c, code: e.target.value.toUpperCase() };
                    set("entryCodes", next);
                  }}
                  autoCapitalize="characters"
                  placeholder="V"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Given out by</Label>
                <OptionSelect
                  label="Team member who gives out this code"
                  value={c.adminId}
                  onChange={(v) => {
                    const next = [...f.entryCodes];
                    next[i] = { ...c, adminId: v };
                    set("entryCodes", next);
                  }}
                  options={codeOwners ?? admins}
                  placeholder="Nobody in particular"
                  allowNone="Nobody in particular"
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove code ${c.code || i + 1}`}
                onClick={() => set("entryCodes", f.entryCodes.filter((x) => x.id !== c.id))}
              >
                <Trash2Icon className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
        <Button
          type="button"
          variant="outline"
          onClick={() => set("entryCodes", [...f.entryCodes, { id: newId(), code: "", adminId: null, label: null }])}
        >
          <PlusIcon className="size-4" /> Add a code
        </Button>
      </Section>

      <Section
        title="Rates on this site"
        hint="Products without a rule keep the normal rate. The most specific rule wins: one product beats its brand. A hand-set price for one product is set under Prices below (product page, Bulk edit or Excel) and always wins."
      >
        <ul className="space-y-3">
          {f.rules.map((r, i) => {
            const update = (patch: Partial<typeof r>) => {
              const next = [...f.rules];
              next[i] = { ...r, ...patch };
              set("rules", next);
            };
            const skuRule = r.scope === "product" || r.scope === "variant";
            return (
              <li key={r.id} className="space-y-2 rounded-lg border border-border p-3">
                <div className="grid gap-2 sm:grid-cols-[11rem_1fr]">
                  <Select
                    value={r.scope}
                    onValueChange={(v) => {
                      const scope = (v as PriceRuleScope) ?? "brand";
                      update({ scope, targetId: null, sku: null, targetLabel: null, kind: scope === "product" || scope === "variant" ? r.kind : "pct" });
                    }}
                    items={scopeItems}
                  >
                    <SelectTrigger aria-label="What the rule applies to" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {scopeItems.map((it) => (
                        <SelectItem key={it.value} value={it.value}>
                          {it.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {r.scope === "brand" ? (
                    <OptionSelect label="Brand" value={r.targetId} onChange={(v) => update({ targetId: v })} options={brands} placeholder="Pick a brand" />
                  ) : r.scope === "category" ? (
                    <OptionSelect label="Category" value={r.targetId} onChange={(v) => update({ targetId: v })} options={categories} placeholder="Pick a category" />
                  ) : skuRule ? (
                    <div>
                      <Input
                        value={r.sku ?? ""}
                        onChange={(e) => update({ sku: e.target.value, targetLabel: null })}
                        placeholder="SKU, e.g. BOAT-AIRDOPES-141"
                        aria-label="SKU"
                        autoCapitalize="characters"
                      />
                      {r.targetLabel ? <p className="mt-1 text-xs text-muted-foreground">{r.targetLabel}</p> : null}
                    </div>
                  ) : (
                    <p className="self-center text-sm text-muted-foreground">Applies to the whole catalogue.</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {skuRule ? (
                    <div className="inline-flex rounded-lg border border-border p-0.5" role="group" aria-label="Rule type">
                      {(["pct", "fixed"] as const).map((k) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => update({ kind: k })}
                          aria-pressed={r.kind === k}
                          className={cn(
                            "h-8 rounded-md px-3 text-sm font-medium",
                            r.kind === k ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted",
                          )}
                        >
                          {k === "pct" ? "± %" : "Fixed ₹"}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      step="any"
                      value={Number.isFinite(r.value) ? r.value : ""}
                      onChange={(e) => update({ value: Number(e.target.value) })}
                      className="w-28"
                      aria-label={r.kind === "pct" ? "Percent change" : "Rate in rupees"}
                    />
                    <span className="text-sm text-muted-foreground">
                      {r.kind === "pct" ? "% (use − for lower)" : "₹ per piece"}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="ml-auto"
                    aria-label="Remove this rule"
                    onClick={() => set("rules", f.rules.filter((x) => x.id !== r.id))}
                  >
                    <Trash2Icon className="size-4" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            set("rules", [
              ...f.rules,
              { id: newId(), scope: "brand", targetId: null, sku: null, targetLabel: null, kind: "pct", value: 5 },
            ])
          }
        >
          <PlusIcon className="size-4" /> Add a rule
        </Button>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Label htmlFor="gw-round">Round adjusted rates to the nearest</Label>
          <Input
            id="gw-round"
            type="number"
            min={0}
            max={100}
            value={f.roundToRupees}
            onChange={(e) => set("roundToRupees", Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
            className="w-20"
          />
          <span className="text-sm text-muted-foreground">rupees (0 = no rounding)</span>
        </div>
      </Section>

      <Section title="What applies on this site" hint="Switch off what this site's shops should not get.">
        <SwitchRow label="Delivery charge" hint="Charge and show delivery on carts and orders." checked={f.deliveryCharge} onChange={(v) => set("deliveryCharge", v)} />
        <SwitchRow label="Brand discounts (billing groups)" hint="The 4% / 6% brand rules." checked={f.billingGroups} onChange={(v) => set("billingGroups", v)} />
        <SwitchRow label="Coupons" hint="Coupon codes in the cart." checked={f.coupons} onChange={(v) => set("coupons", v)} />
        <SwitchRow label="Price offers" hint="Include its shops in offers like the Christmas offer." checked={f.priceOffers} onChange={(v) => set("priceOffers", v)} />
        <SwitchRow label="Courier details" hint="Ask for the delivery address and courier before an order (when it is on in Settings)." checked={f.courierDetails} onChange={(v) => set("courierDetails", v)} />
      </Section>

      <Section
        title="Team for this site"
        hint="Ticked members see and handle only this site's shops, requests, orders and renewals. Owners always see everything."
      >
        {admins.length === 0 ? (
          <p className="text-sm text-muted-foreground">No team members yet. Add them under Users first.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {admins.map((a) => {
              const on = f.teamAdminIds.includes(a.id);
              return (
                <li key={a.id}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2 hover:bg-muted">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={on}
                      onChange={(e) =>
                        set("teamAdminIds", e.target.checked ? [...f.teamAdminIds, a.id] : f.teamAdminIds.filter((x) => x !== a.id))
                      }
                    />
                    <span className="text-sm font-medium">{a.name}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-10 -mx-1 flex items-center justify-end gap-3 rounded-xl border border-border bg-background/95 px-4 py-3 shadow-lg backdrop-blur lg:bottom-4">
        <p className="mr-auto text-sm text-muted-foreground">Changes apply to the site within a minute.</p>
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Saving…" : "Save site"}
        </Button>
      </div>
    </form>
  );
}
