"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ConfirmSheet, EmptyState } from "@/components/common";
import { Pager } from "@/components/common/Pager";
import { compactRupees, plural, shortIstDate } from "@/lib/access-board";
import {
  OFFER_GOAL_PERCENT,
  OFFER_TABS,
  OFFER_TAB_LABEL,
  offerClosesAt,
  percent,
  type OfferTab,
} from "@/lib/access-offer";
import { accessMessage, offerMessage } from "@/lib/message-templates";
import { endOfferAction, openNextShopsAction } from "@/server/actions/access-offer";
import type { OfferFeedback, OfferInfo, OfferPage, OfferProgress } from "@/server/services/access-offer";

import { CountTabs } from "./CountTabs";
import { OfferFeedbackList } from "./OfferFeedbackList";
import { OfferMessages } from "./OfferMessages";
import { ShopList } from "./ShopList";

/**
 * A price offer while it runs (and its result afterwards). Each day the team
 * opens the next shops and works that one shared list: message, call, group.
 */
export function OfferBoard({
  offer,
  progress,
  tab,
  shops,
  feedback,
  messages,
  now,
  canManage,
}: {
  offer: OfferInfo;
  progress: OfferProgress;
  tab: OfferTab;
  /** The open tab's shops; null on "What shops say". */
  shops: OfferPage | null;
  feedback: OfferFeedback;
  messages: Omit<React.ComponentProps<typeof OfferMessages>, "audience">;
  now: number;
  canManage: boolean;
}) {
  const router = useRouter();
  const at = React.useMemo(() => new Date(now), [now]);
  const tabs = offer.live ? OFFER_TABS : OFFER_TABS.filter((t) => t !== "today");
  const rate = percent(progress.ordered, progress.opened);
  const next = Math.min(progress.waiting, offer.dailyTarget);

  async function openToday() {
    const r = await openNextShopsAction({ id: offer.id }).catch(() => null);
    if (!r || !r.ok) {
      toast.error(r ? r.error : "No connection. Please try again.");
      throw new Error("not opened");
    }
    toast.success(`Prices are open for ${plural(r.opened, "shop")}.`);
    router.replace(`/admin/access/offer?id=${offer.id}&tab=today`);
    router.refresh();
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
                ? `${plural(progress.opened, "shop")} opened, ${progress.waiting} to go`
                : `Ended ${shortIstDate(new Date(offer.endedAt ?? offer.endsAt))}. ${plural(progress.opened, "shop")} opened.`}
            </p>
            <p className="text-sm text-muted-foreground">
              {progress.ordered > 0 ? `Orders worth ${compactRupees(progress.orderValuePaise)}` : "No orders yet"}
            </p>
          </div>
          <div className="flex gap-2">
          {offer.live && canManage ? (
            <ConfirmSheet
              destructive
              title="End this offer now?"
              description="Prices close for every opened shop that hasn't ordered, and no more shops open. Shops that ordered, or that you extended yourself, keep their access."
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
        </div>
        {progress.opened > 0 ? (
          <div className="space-y-1.5">
            <p className="text-sm">
              {progress.ordered} of {plural(progress.opened, "opened shop")} ordered ({rate}%). Goal: {OFFER_GOAL_PERCENT}%.
            </p>
            <div
              role="progressbar"
              aria-label="Opened shops that ordered"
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
        {offer.live && !offer.openedToday && next > 0 && canManage ? (
          <ConfirmSheet
            title={`Open prices for the next ${plural(next, "shop")}?`}
            description={`Each can see prices and order till ${shortIstDate(offerClosesAt(at, offer.daysEach))}. Message and call them today.`}
            confirmLabel="Open prices"
            onConfirm={openToday}
            trigger={<Button className="h-12 w-full text-base">Open today&apos;s {next}</Button>}
          />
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
          steps={shops.steps ?? undefined}
          message={(e, now) =>
            shops.steps && offer.live ? offerMessage(messages.kit, e, now) : accessMessage(messages.kit, e, now)
          }
        />
      )}
      {shops && shops.pageCount > 1 ? (
        <Pager page={shops.page} pageCount={shops.pageCount} total={shops.total} pageSize={shops.pageSize} />
      ) : null}
      {offer.live ? <OfferMessages audience={offer.audience} {...messages} /> : null}
    </div>
  );
}

function emptyText(tab: OfferTab, p: OfferProgress, offer: OfferInfo): { title: string; description?: string } {
  if (tab === "ordered") return { title: offer.live ? "No orders yet" : "No shop ordered during this offer" };
  if (tab === "earlier") return { title: "Nothing from earlier days", description: "Today's shops move here tomorrow if they haven't ordered." };
  if (tab === "waiting" || (p.waiting === 0 && !offer.openedToday)) return { title: "Every shop has been opened" };
  if (offer.openedToday) return { title: "Every shop opened today has ordered" };
  return { title: "Today's shops aren't open yet", description: "Open them when the team is ready to message and call." };
}
