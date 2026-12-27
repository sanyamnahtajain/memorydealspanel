"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, MessageCircle, PhoneCall, Star } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/common/EmptyState";
import { GatewayBadge } from "@/components/admin/gateway/GatewayBadge";
import { telLink } from "@/components/admin/access/LogFollowUpSheet";
import { buildWhatsAppLink } from "@/lib/whatsapp-link";
import { plural, shortIstDate } from "@/lib/access-board";
import { FEEDBACK_NOTE_MAX, daysAgoLabel, type OrderFeedback } from "@/lib/feedback";
import { markFeedbackAskedAction, saveFeedbackAnswerAction } from "@/server/actions/order-feedback";
import type { FeedbackShop } from "@/server/services/order-feedback";

/**
 * admin › Feedback. "Due": shops whose orders went out a few days ago —
 * WhatsApp (pre-filled, editable in Message templates) or "Asked on call"
 * moves the shop to "Asked". "Asked": what each shop said, saved as a 1–5
 * rating and a note per order.
 */
export function FeedbackBoard({
  view,
  shops,
  messages,
  counts,
  now,
}: {
  view: "due" | "asked";
  shops: FeedbackShop[];
  /** Pre-filled WhatsApp text per customerId (Due only). */
  messages: Record<string, string>;
  counts: { due: number; asked: number };
  now: number;
}) {
  const router = useRouter();
  const [hidden, setHidden] = React.useState<ReadonlySet<string>>(new Set());
  const visible = shops.filter((s) => !hidden.has(s.customerId));

  async function markAsked(s: FeedbackShop, channel: "WHATSAPP" | "CALL") {
    setHidden((h) => new Set(h).add(s.customerId));
    const res = await markFeedbackAskedAction({
      customerId: s.customerId,
      orderIds: s.orders.map((o) => o.id),
      channel,
    });
    if (!res.ok) {
      setHidden((h) => {
        const n = new Set(h);
        n.delete(s.customerId);
        return n;
      });
      toast.error(res.error);
      return;
    }
    toast.success(`${s.businessName} moved to Asked.`, {
      description: "Add their rating and note there when they reply.",
    });
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <nav aria-label="Feedback lists" className="flex gap-2">
        {(
          [
            ["due", "Due", counts.due],
            ["asked", "Asked", counts.asked],
          ] as const
        ).map(([v, label, n]) => (
          <Link
            key={v}
            href={v === "due" ? "/admin/feedback" : "/admin/feedback?view=asked"}
            aria-current={view === v ? "page" : undefined}
            className={cn(
              "inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              view === v ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:bg-muted",
            )}
          >
            {label}
            <span
              className={cn(
                "rounded-full px-1.5 text-xs tabular-nums",
                view === v ? "bg-primary-foreground/20" : "bg-muted text-muted-foreground",
              )}
            >
              {n}
            </span>
          </Link>
        ))}
      </nav>

      {visible.length === 0 ? (
        <EmptyState
          title={view === "due" ? "No feedback due" : "Nothing asked in the last 30 days"}
          description={
            view === "due"
              ? "Shops appear here a few days after their order goes out (Dispatched or Fulfilled)."
              : "Shops you message from Due show up here with their rating and note."
          }
        />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {visible.map((s) =>
            view === "due" ? (
              <DueRow key={s.customerId} shop={s} message={messages[s.customerId] ?? ""} now={now} onAsked={markAsked} />
            ) : (
              <AskedRow key={s.customerId} shop={s} />
            ),
          )}
        </ul>
      )}
    </div>
  );
}

function ShopHead({ shop }: { shop: FeedbackShop }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium [overflow-wrap:anywhere]">{shop.businessName}</span>
        <GatewayBadge label={shop.badge} />
      </div>
      <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
        {[shop.contactName, shop.city, shop.phone].filter(Boolean).join(" · ")}
      </p>
    </>
  );
}

function DueRow({
  shop,
  message,
  now,
  onAsked,
}: {
  shop: FeedbackShop;
  message: string;
  now: number;
  onAsked: (s: FeedbackShop, channel: "WHATSAPP" | "CALL") => void;
}) {
  const wa = shop.phone ? buildWhatsAppLink(shop.phone, message.split("\n")) : null;
  const tel = telLink(shop.phone);
  return (
    <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1">
        <ShopHead shop={shop} />
        <ul className="mt-1 space-y-0.5 text-xs">
          {shop.orders.map((o) => (
            <li key={o.id}>
              <Link href={`/admin/orders/${o.id}`} className="font-medium text-foreground hover:underline">
                #{o.orderNumber}
              </Link>
              <span className="text-muted-foreground">
                {" "}
                · {plural(o.itemCount, "item")} · went out {shortIstDate(new Date(o.wentOutAt))} (
                {daysAgoLabel(new Date(o.wentOutAt), new Date(now))})
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex shrink-0 gap-2">
        {wa ? (
          <a
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onAsked(shop, "WHATSAPP")}
            aria-label={`Ask ${shop.businessName} for feedback on WhatsApp`}
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1f9d55] px-3.5 text-sm font-semibold text-white outline-none hover:bg-[#188a4a] focus-visible:ring-3 focus-visible:ring-ring/50 sm:flex-none"
          >
            <MessageCircle aria-hidden className="size-4" />
            WhatsApp
          </a>
        ) : (
          <span className="inline-flex h-10 flex-1 items-center justify-center rounded-lg border border-dashed border-border px-3 text-xs text-muted-foreground sm:flex-none">
            No phone
          </span>
        )}
        {tel ? (
          <a
            href={tel}
            onClick={() => onAsked(shop, "CALL")}
            aria-label={`Call ${shop.businessName} for feedback`}
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 md:hidden"
          >
            <PhoneCall aria-hidden className="size-4" />
            Call
          </a>
        ) : null}
        <button
          type="button"
          onClick={() => onAsked(shop, "CALL")}
          className={cn(
            "inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 sm:flex-none",
            tel && "hidden md:inline-flex",
          )}
        >
          <Check aria-hidden className="size-4" />
          Asked on call
        </button>
      </div>
    </li>
  );
}

function AskedRow({ shop }: { shop: FeedbackShop }) {
  return (
    <li className="px-4 py-3">
      <ShopHead shop={shop} />
      <ul className="mt-2 space-y-3">
        {shop.orders.map((o) => (
          <AnswerForm key={o.id} orderId={o.id} orderNumber={o.orderNumber} feedback={o.feedback} />
        ))}
      </ul>
    </li>
  );
}

function AnswerForm({
  orderId,
  orderNumber,
  feedback,
}: {
  orderId: string;
  orderNumber: string;
  feedback: OrderFeedback | null;
}) {
  const [rating, setRating] = React.useState<number | null>(feedback?.rating ?? null);
  const [note, setNote] = React.useState(feedback?.note ?? "");
  const [saving, setSaving] = React.useState(false);
  const [saved, setSaved] = React.useState(feedback);
  const dirty = rating !== (saved?.rating ?? null) || note.trim() !== (saved?.note ?? "");

  async function save() {
    if (saving || !dirty) return;
    setSaving(true);
    const res = await saveFeedbackAnswerAction({ orderId, rating, note: note.trim() || null });
    setSaving(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setSaved(res.feedback);
    toast.success("Feedback saved.");
  }

  return (
    <li className="rounded-lg border border-border bg-background p-3">
      <p className="text-xs text-muted-foreground">
        <Link href={`/admin/orders/${orderId}`} className="font-medium text-foreground hover:underline">
          #{orderNumber}
        </Link>
        {feedback
          ? ` · asked ${shortIstDate(new Date(feedback.askedAt))} by ${feedback.askedByName || "the team"} on ${
              feedback.channel === "CALL" ? "a call" : "WhatsApp"
            }`
          : null}
      </p>
      <div className="mt-2 flex items-center gap-1" role="radiogroup" aria-label={`Rating for order ${orderNumber}`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={`${n} of 5`}
            onClick={() => setRating(rating === n ? null : n)}
            className="grid size-9 place-items-center rounded-md outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Star
              aria-hidden
              className={cn("size-5", rating !== null && n <= rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground")}
            />
          </button>
        ))}
        {rating ? <span className="ml-1 text-xs text-muted-foreground">{rating} of 5</span> : null}
      </div>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={FEEDBACK_NOTE_MAX}
        rows={2}
        placeholder="What did the shop say?"
        aria-label={`What the shop said about order ${orderNumber}`}
        className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-base shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm"
      />
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {saved?.answeredAt ? `Saved ${shortIstDate(new Date(saved.answeredAt))}` : "No answer saved yet"}
        </span>
        <Button size="sm" onClick={save} disabled={!dirty || saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </li>
  );
}
