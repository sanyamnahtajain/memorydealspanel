"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Copy } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ConfirmSheet, EmptyState } from "@/components/common";
import { Pager } from "@/components/common/Pager";
import { compactRupees, plural, shortIstDate } from "@/lib/access-board";
import {
  OFFER_GOAL_PERCENT,
  OFFER_TABS,
  OFFER_TAB_LABEL,
  offerGroupMessage,
  offerMessage,
  percent,
  type OfferTab,
} from "@/lib/access-offer";
import { copyText } from "@/lib/clipboard";
import { endOfferAction } from "@/server/actions/access-offer";
import type { OfferFeedback, OfferInfo, OfferPage, OfferProgress } from "@/server/services/access-offer";

import { CountTabs } from "./CountTabs";
import { OfferFeedbackList } from "./OfferFeedbackList";
import { ShopList } from "./ShopList";

/**
 * A price offer while it runs (and its result afterwards). The team works one
 * shared list: today's shops, each with three steps (message, call, group).
 */
export function OfferBoard({
  offer,
  progress,
  tab,
  shops,
  feedback,
  now,
  canManage,
}: {
  offer: OfferInfo;
  progress: OfferProgress;
  tab: OfferTab;
  /** The open tab's shops; null on "What shops say". */
  shops: OfferPage | null;
  feedback: OfferFeedback;
  now: number;
  canManage: boolean;
}) {
  const router = useRouter();
  const at = React.useMemo(() => new Date(now), [now]);
  const tabs = offer.live ? OFFER_TABS : OFFER_TABS.filter((t) => t !== "today");
  const rate = percent(progress.reachedOrdered, progress.reached);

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
    router.replace(`/admin/access/offer?id=${offer.id}&tab=ordered`);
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
              {progress.ordered > 0
                ? `${plural(progress.ordered, "shop")} of ${progress.shops} ordered, worth ${compactRupees(progress.orderValuePaise)}`
                : `${plural(progress.shops, "shop")}, no orders ${offer.live ? "yet" : "came in"}`}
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
        {progress.reached > 0 ? (
          <div className="space-y-1.5">
            <p className="text-sm">
              {progress.reachedOrdered} of {plural(progress.reached, "contacted shop")} ordered ({rate}%). Goal: {OFFER_GOAL_PERCENT}%.
            </p>
            <div
              role="progressbar"
              aria-label="Contacted shops that ordered"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={rate}
              className="relative h-2 rounded-full bg-muted"
            >
              <div className="h-full rounded-full bg-success transition-[width] duration-300" style={{ width: `${rate}%` }} />
              <span aria-hidden className="absolute -inset-y-1 w-0.5 bg-foreground/60" style={{ left: `${OFFER_GOAL_PERCENT}%` }} />
            </div>
          </div>
        ) : null}
        {offer.live ? (
          <Button variant="outline" onClick={copyGroupText} className="h-11 w-full sm:w-auto">
            <Copy aria-hidden /> Copy text for customer groups
          </Button>
        ) : null}
      </section>

      <CountTabs
        label="Shops in this offer"
        active={tab}
        tabs={tabs.map((t) => ({
          key: t,
          label: OFFER_TAB_LABEL[t],
          count: t === "feedback" ? feedback.total : progress[t],
          href: `/admin/access/offer?id=${offer.id}&tab=${t}`,
        }))}
      />

      {shops === null ? (
        <OfferFeedbackList feedback={feedback} now={at} />
      ) : shops.rows.length === 0 ? (
        <EmptyState illustration="empty-box" {...emptyText(tab, progress, offer)} />
      ) : (
        <ShopList
          rows={shops.rows}
          now={at}
          steps={shops.steps}
          message={offer.live ? (e, now) => offerMessage(offer, e, now) : undefined}
        />
      )}
      {shops && shops.pageCount > 1 ? (
        <Pager page={shops.page} pageCount={shops.pageCount} total={shops.total} pageSize={shops.pageSize} />
      ) : null}
    </div>
  );
}

function emptyText(tab: OfferTab, p: OfferProgress, offer: OfferInfo): { title: string; description?: string } {
  if (tab === "ordered") return { title: offer.live ? "No orders yet" : "No shop ordered during this offer" };
  if (tab === "contacted") return { title: "Nothing from earlier days", description: "Shops you contact today move here tomorrow if they haven't ordered." };
  if (p.waiting === 0) return { title: "Every shop has been contacted" };
  return {
    title: "Every shop for today has ordered",
    description: `The next ${Math.min(p.waiting, offer.dailyTarget)} show up here tomorrow. Spreading them out keeps your WhatsApp number safe.`,
  };
}
