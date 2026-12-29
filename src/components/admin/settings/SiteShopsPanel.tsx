"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeftRight, MapPin, Search, Store } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmSheet } from "@/components/common/ConfirmSheet";
import { findShopsByPhoneAction, moveShopsToSiteAction } from "@/server/actions/gateways";
import type { SiteShopRow } from "@/server/services/gateway-moves";

type Tab = "area" | "site";

const STATUS_TONE: Record<string, string> = {
  APPROVED: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  PENDING: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  EXPIRED: "bg-muted text-muted-foreground",
  REJECTED: "bg-muted text-muted-foreground",
  BLOCKED: "bg-destructive/10 text-destructive",
};

function statusLabel(s: string): string {
  return s.charAt(0) + s.slice(1).toLowerCase();
}

/**
 * Settings › Sites › <site>: which shops belong where, and a way to move them
 * — no developer needed. "From this area" lists main-site shops whose city is
 * one of this site's area cities (e.g. Faridabad shops that signed up before
 * Faridabad had its own address). Moving changes only which site the shop
 * belongs to; its rates, discounts and delivery follow at once.
 */
export function SiteShopsPanel({
  gatewayId,
  siteName,
  siteHost,
  areaShops,
  siteShops,
}: {
  gatewayId: string;
  siteName: string;
  siteHost: string;
  areaShops: SiteShopRow[];
  siteShops: SiteShopRow[];
}) {
  const router = useRouter();
  const [tab, setTab] = React.useState<Tab>(areaShops.length > 0 ? "area" : "site");
  const [query, setQuery] = React.useState("");
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  // Shops found by mobile number (any city), shown on top of the area list.
  const [found, setFound] = React.useState<SiteShopRow[]>([]);
  const [phone, setPhone] = React.useState("");
  const [finding, setFinding] = React.useState(false);

  async function findByPhone(e: React.FormEvent) {
    e.preventDefault();
    if (finding) return;
    setFinding(true);
    const res = await findShopsByPhoneAction({ phone });
    setFinding(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const others = res.shops.filter((x) => x.gatewayId !== gatewayId);
    if (res.shops.length === 0) toast.error("No shop has that mobile number.");
    else if (others.length === 0) toast.info(`That shop is already on ${siteName}.`);
    else {
      setFound((prev) => [...others, ...prev.filter((p) => !others.some((o) => o.id === p.id))]);
      setPicked((prev) => new Set([...prev, ...others.map((o) => o.id)]));
    }
  }

  const rows =
    tab === "area"
      ? [...found, ...areaShops.filter((a) => !found.some((f) => f.id === a.id))]
      : siteShops;
  const q = query.trim().toLowerCase();
  const shown = q
    ? rows.filter((r) => `${r.businessName} ${r.contactName} ${r.city ?? ""}`.toLowerCase().includes(q))
    : rows;
  const pickedShown = shown.filter((r) => picked.has(r.id));
  const allShownPicked = shown.length > 0 && pickedShown.length === shown.length;

  function switchTab(next: Tab) {
    setTab(next);
    setPicked(new Set());
    setQuery("");
  }

  function toggle(id: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setPicked(allShownPicked ? new Set() : new Set(shown.map((r) => r.id)));
  }

  async function move() {
    const ids = pickedShown.map((r) => r.id);
    const res = await moveShopsToSiteAction({ customerIds: ids, gatewayId: tab === "area" ? gatewayId : null });
    if (!res.ok) {
      toast.error(res.error);
      throw new Error(res.error);
    }
    toast.success(
      tab === "area"
        ? `${res.moved} shop${res.moved === 1 ? "" : "s"} moved to ${siteName}.`
        : `${res.moved} shop${res.moved === 1 ? "" : "s"} moved back to the main site.`,
    );
    setPicked(new Set());
    router.refresh();
  }

  const count = pickedShown.length;
  const moveLabel =
    tab === "area"
      ? `Move ${count || ""} to ${siteName}`.replace("  ", " ")
      : `Move ${count || ""} back to main site`.replace("  ", " ");

  return (
    <div className="space-y-4">
      {/* Tabs */}
      <div role="tablist" aria-label="Shops" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm">
        {(
          [
            ["area", `From ${siteName}, on main site`, areaShops.length],
            ["site", `On ${siteName}`, siteShops.length],
          ] as const
        ).map(([key, label, n]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => switchTab(key)}
            className={`flex min-h-10 items-center justify-center gap-1.5 rounded-md px-2 text-center font-medium transition-colors ${
              tab === key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <span className="truncate">{label}</span>
            <span className="rounded-full bg-primary/10 px-1.5 text-xs text-primary">{n}</span>
          </button>
        ))}
      </div>

      <p className="text-xs text-muted-foreground">
        {tab === "area"
          ? `Shops whose city is one of ${siteName}'s area cities but which signed up on the main site. They see main-site rates until you move them.`
          : `Shops that belong to ${siteName}. They sign in at ${siteHost} and see its rates.`}
      </p>

      {tab === "area" ? (
        <form onSubmit={findByPhone} className="flex gap-2">
          <Input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            inputMode="tel"
            placeholder="Any shop by mobile number, e.g. 98765 43210"
            aria-label="Find a shop by mobile number"
            maxLength={20}
          />
          <Button type="submit" variant="outline" disabled={finding || phone.replace(/\D/g, "").length < 10} className="shrink-0">
            {finding ? "Finding…" : "Find"}
          </Button>
        </form>
      ) : null}

      {rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center">
          <span className="grid size-10 place-items-center rounded-full bg-primary/10 text-primary">
            {tab === "area" ? <MapPin aria-hidden className="size-5" /> : <Store aria-hidden className="size-5" />}
          </span>
          <p className="text-sm text-muted-foreground">
            {tab === "area" ? "No main-site shops from this area." : `No shops on ${siteName} yet.`}
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search shop, name or city"
                aria-label="Search shops"
                className="pl-9"
              />
            </div>
            <ConfirmSheet
              title={tab === "area" ? `Move ${count} shop${count === 1 ? "" : "s"} to ${siteName}?` : `Move ${count} shop${count === 1 ? "" : "s"} back to the main site?`}
              description={
                tab === "area"
                  ? `From now on they see ${siteName}'s rates and switches (discounts, delivery, coupons), open carts included. Past orders keep their prices. They sign in at ${siteHost}; on the main site they get a button to go there.`
                  : `From now on they see main-site rates, discounts and delivery, open carts included. Past orders keep their prices. They sign in on the main site.`
              }
              confirmLabel={tab === "area" ? `Move to ${siteName}` : "Move to main site"}
              onConfirm={move}
              trigger={
                <Button type="button" disabled={count === 0} className="shrink-0">
                  <ArrowLeftRight className="size-4" /> {moveLabel}
                </Button>
              }
            />
          </div>

          <div className="overflow-hidden rounded-lg border">
            <label className="flex items-center gap-3 border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">
              <input type="checkbox" className="size-4 accent-[var(--color-primary)]" checked={allShownPicked} onChange={toggleAll} />
              {allShownPicked ? "Unselect all" : `Select all ${shown.length}`}
            </label>
            <ul className="max-h-[28rem] divide-y overflow-y-auto overscroll-contain">
              {shown.map((r) => (
                <li key={r.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-muted/40">
                    <input type="checkbox" className="size-4 shrink-0 accent-[var(--color-primary)]" checked={picked.has(r.id)} onChange={() => toggle(r.id)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{r.businessName}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {r.contactName}
                        {r.city ? ` · ${r.city}` : ""}
                      </span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[0.7rem] font-medium ${STATUS_TONE[r.status] ?? "bg-muted text-muted-foreground"}`}>
                      {statusLabel(r.status)}
                    </span>
                  </label>
                </li>
              ))}
              {shown.length === 0 ? <li className="px-3 py-4 text-center text-sm text-muted-foreground">No shop matches “{query}”.</li> : null}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
