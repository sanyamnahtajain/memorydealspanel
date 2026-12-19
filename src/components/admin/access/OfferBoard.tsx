"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Copy } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ConfirmSheet, EmptyState } from "@/components/common";
import { Pager } from "@/components/common/Pager";
import { compactRupees, plural, shortIstDate, type AccessBoardEntry } from "@/lib/access-board";
import { OFFER_TABS, OFFER_TAB_LABEL, offerGroupMessage, offerMessage, type OfferTab } from "@/lib/access-offer";
import { copyText } from "@/lib/clipboard";
import { endOfferAction } from "@/server/actions/access-offer";
import type { OfferInfo, OfferProgress } from "@/server/services/access-offer";

import { CountTabs } from "./CountTabs";
import { ShopList } from "./ShopList";

/**
 * A price offer while it runs (and its result afterwards): today's shops to
 * message, who is still waiting, who was messaged, who ordered.
 */
export function OfferBoard({
  offer,
  total: all,
  lists,
  list,
  leftToday,
  tab,
  rows,
  page,
  pageCount,
  rowTotal,
  pageSize,
  now,
  canManage,
}: {
  offer: OfferInfo;
  /** The whole offer. */
  total: OfferProgress;
  /** Each sender's own list, and which one is open. */
  lists: OfferProgress[];
  list: number;
  leftToday: number;
  tab: OfferTab;
  rows: AccessBoardEntry[];
  page: number;
  pageCount: number;
  rowTotal: number;
  pageSize: number;
  now: number;
  canManage: boolean;
}) {
  const router = useRouter();
  const at = React.useMemo(() => new Date(now), [now]);
  const tabs = offer.live ? OFFER_TABS : OFFER_TABS.filter((t) => t !== "today");
  const progress = lists[list];
  const shared = offer.senders.length > 1;
  const url = (l: number, t: OfferTab) => `/admin/access/offer?id=${offer.id}&list=${l}&tab=${t}`;
  const done = Math.min(progress.contactedToday, offer.dailyTarget);

  async function copyGroupText() {
    try {
      await copyText(offerGroupMessage(offer, new Date()));
      toast.success("Copied. Paste it in the group with your video.");
    } catch {
      toast.error("Couldn't copy. Please try again.");
    }
  }

  async function end() {
    const r = await endOfferAction({ id: offer.id }).catch(() => null);
    if (!r || !r.ok) {
      toast.error(r ? r.error : "No connection. Please try again.");
      throw new Error("not ended");
    }
    toast.success(`Offer ended. Prices closed for ${plural(r.closed, "shop")}.`);
    // Stay on this offer's result; without an id the page offers a new one.
    router.replace(`/admin/access/offer?id=${offer.id}&list=${list}&tab=ordered`);
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <section className="space-y-4 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium">
              {offer.live
                ? `Prices open till ${shortIstDate(new Date(offer.endsAt))}`
                : `Ended ${shortIstDate(new Date(offer.endedAt ?? offer.endsAt))}`}
            </p>
            <p className="text-sm text-muted-foreground">
              {all.ordered > 0
                ? `${plural(all.ordered, "shop")} of ${all.shops} ordered, worth ${compactRupees(all.orderValuePaise)}`
                : `${plural(all.shops, "shop")}, no orders ${offer.live ? "yet" : "came in"}`}
            </p>
          </div>
          {offer.live && canManage ? (
            <ConfirmSheet
              destructive
              title="End this offer now?"
              description="Prices close for every shop that hasn't ordered. Shops that ordered, or that you extended yourself, keep their access."
              confirmLabel="End offer"
              cancelLabel="Keep it running"
              onConfirm={end}
              trigger={
                <Button variant="outline" size="sm">
                  End early
                </Button>
              }
            />
          ) : null}
        </div>
        {offer.live ? (
          <Button variant="outline" onClick={copyGroupText} className="h-11 w-full sm:w-auto">
            <Copy aria-hidden /> Copy text for customer groups
          </Button>
        ) : null}
      </section>

      {shared ? (
        <CountTabs
          label="Whose list"
          active={String(list)}
          tabs={offer.senders.map((x, i) => ({
            key: String(i),
            label: x.name,
            count: lists[i].waiting,
            href: url(i, tab),
          }))}
        />
      ) : null}

      <section className="space-y-4">
        {offer.live ? (
          <div className="space-y-1.5">
            <div className="flex justify-between text-sm">
              <span>{shared ? `${offer.senders[list].name}, contacted today` : "Contacted today"}</span>
              <span className="font-medium tabular-nums">
                {progress.contactedToday} of {offer.dailyTarget}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Contacted today"
              aria-valuemin={0}
              aria-valuemax={offer.dailyTarget}
              aria-valuenow={done}
              className="h-2 overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-300"
                style={{ width: `${(done / offer.dailyTarget) * 100}%` }}
              />
            </div>
          </div>
        ) : null}
      </section>

      <CountTabs
        label="Shops in this offer"
        active={tab}
        tabs={tabs.map((t) => ({
          key: t,
          label: OFFER_TAB_LABEL[t],
          count: t === "today" ? leftToday : progress[t],
          href: url(list, t),
        }))}
      />

      {rows.length === 0 ? (
        <EmptyState illustration="empty-box" {...emptyText(tab, progress, offer)} />
      ) : (
        <ShopList rows={rows} now={at} message={offer.live ? (e, at) => offerMessage(offer, e, at) : undefined} />
      )}
      {pageCount > 1 ? <Pager page={page} pageCount={pageCount} total={rowTotal} pageSize={pageSize} /> : null}
    </div>
  );
}

function emptyText(tab: OfferTab, p: OfferProgress, offer: OfferInfo): { title: string; description?: string } {
  if (tab === "ordered") return { title: offer.live ? "No orders yet" : "No shop ordered during this offer" };
  if (tab === "messaged") return { title: "No one is waiting on a reply", description: "Shops you message or call show up here until they order." };
  if (p.waiting === 0) return { title: "Every shop on this list has been contacted" };
  return {
    title: "Today's messages are done",
    description: `The next ${Math.min(p.waiting, offer.dailyTarget)} shops show up here tomorrow. Spreading them out keeps your WhatsApp number safe.`,
  };
}
