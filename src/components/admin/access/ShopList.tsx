"use client";

import { GatewayBadge } from "@/components/admin/gateway/GatewayBadge";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ClipboardList, MessageCircle, PhoneCall } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { buildWhatsAppLink } from "@/lib/whatsapp-link";
import type { OfferStep } from "@/lib/access-offer";
import {
  CHANNEL_LABEL,
  compactRupees,
  contactedTodayLabel,
  followUpLine,
  isOutgoing,
  istDayStart,
  lastOrderLabel,
  plural,
  shortIstDate,
  type AccessBoardEntry,
  type FollowUpSummary,
} from "@/lib/access-board";
import { logFollowUpAction } from "@/server/actions/access-board";

import { CustomerDetailModal, type CustomerDetailSeed } from "@/components/admin/customers/CustomerDetailModal";
import { CartLine } from "./CartLine";
import { OfferSteps } from "./OfferSteps";
import { LogFollowUpSheet, telLink } from "./LogFollowUpSheet";

/**
 * ShopList — THE list of shops to contact: who they are, orders, cart, last
 * follow-up, and WhatsApp / Call / profile in place. Every screen that lists
 * shops to follow up (Shop access, price offers) renders this, so a shop looks
 * and behaves the same everywhere. It owns the call form and the profile.
 */
export function ShopList({
  rows: serverRows,
  now,
  showDue = false,
  message,
  steps,
}: {
  rows: AccessBoardEntry[];
  now: Date;
  /** Show the planned contact date as a "due" badge even when it isn't today. */
  showDue?: boolean;
  /** The WhatsApp text for a shop. */
  message: (entry: AccessBoardEntry, now: Date) => string;
  /** Offer only: steps done per shop. Shows Message / Call / Group ticks. */
  steps?: Record<string, OfferStep[]>;
}) {
  const router = useRouter();

  // Follow-ups logged on this screen show at once (the server confirms on refresh).
  const [patched, setPatched] = React.useState<Record<string, FollowUpSummary[]>>({});
  const [rowsSeen, setRowsSeen] = React.useState(serverRows);
  if (rowsSeen !== serverRows) {
    // Fresh server data already includes what was patched in.
    setRowsSeen(serverRows);
    setPatched({});
  }
  const rows = React.useMemo(
    () =>
      serverRows.map((r) => {
        const logged = patched[r.customerId];
        const f = logged?.at(-1);
        if (!f) return r;
        return {
          ...r,
          lastFollowUp: f,
          followUpCount: r.followUpCount + logged.length,
          nextFollowUpAt: isOutgoing(f.channel) && !f.nextAt ? r.nextFollowUpAt : f.nextAt,
        };
      }),
    [serverRows, patched],
  );

  const [logFor, setLogFor] = React.useState<AccessBoardEntry | null>(null);
  // A new key per opening, so the call form always starts empty.
  const [logKey, setLogKey] = React.useState(0);
  const [profileFor, setProfileFor] = React.useState<CustomerDetailSeed | null>(null);

  function onLogged(customerId: string, f: FollowUpSummary) {
    setPatched((p) => ({ ...p, [customerId]: [...(p[customerId] ?? []), f] }));
    router.refresh();
  }

  /** Log a message we sent. Not awaited: the chat opens right away. */
  function onSent(e: AccessBoardEntry, channel: "WHATSAPP" | "GROUP") {
    logFollowUpAction({ customerId: e.customerId, channel, outcome: "MESSAGED" })
      .then((r) => {
        if (r.ok) onLogged(e.customerId, r.followUp);
        else toast.error(`The ${CHANNEL_LABEL[channel]} wasn't saved: ${r.error}`);
      })
      .catch(() => toast.error(`The ${CHANNEL_LABEL[channel]} wasn't saved (no connection).`));
  }

  return (
    <>
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {rows.map((e) => (
          <Row
            key={e.customerId}
            entry={e}
            now={now}
            showDue={showDue}
            message={message(e, now)}
            onWhatsApp={(x) => onSent(x, "WHATSAPP")}
            steps={
              steps && (
                <OfferSteps
                  shop={e.businessName}
                  done={[...(steps[e.customerId] ?? []), ...(patched[e.customerId] ?? []).map((f) => f.channel)]}
                  onGroupSent={() => onSent(e, "GROUP")}
                />
              )
            }
            onLog={() => {
              setLogKey((k) => k + 1);
              setLogFor(e);
            }}
            onProfile={() =>
              setProfileFor({
                id: e.customerId,
                businessName: e.businessName,
                contactName: e.contactName,
                city: e.city,
                phone: e.phone ?? undefined,
                expiresAt: e.expiresAt,
              })
            }
          />
        ))}
      </ul>

      <LogFollowUpSheet
        formKey={logKey}
        entry={logFor}
        open={logFor !== null}
        onOpenChange={(o) => {
          if (!o) setLogFor(null);
        }}
        onLogged={onLogged}
      />

      {/* The full profile in place: extend access, edit details, see history —
          without leaving the list mid-call. */}
      <CustomerDetailModal
        customer={profileFor}
        open={profileFor !== null}
        onOpenChange={(o) => {
          if (o) return;
          setProfileFor(null);
          router.refresh();
        }}
      />
    </>
  );
}

function Row({
  entry,
  now,
  showDue,
  message,
  steps,
  onWhatsApp,
  onLog,
  onProfile,
}: {
  entry: AccessBoardEntry;
  now: Date;
  showDue: boolean;
  message: string;
  steps?: React.ReactNode;
  onWhatsApp: (e: AccessBoardEntry) => void;
  onLog: () => void;
  onProfile: () => void;
}) {
  const ends = entry.expiresAt ? new Date(entry.expiresAt) : null;
  const ended = ends ? ends.getTime() <= now.getTime() : false;
  // An order after the team's last contact answers any planned call-back.
  const orderedSinceContact = Boolean(
    entry.lastFollowUp && entry.lastOrderAt && entry.lastOrderAt > entry.lastFollowUp.at,
  );
  const next = entry.nextFollowUpAt && !orderedSinceContact ? new Date(entry.nextFollowUpAt) : null;
  const dueBy = next ? next.getTime() < istDayStart(now, 1).getTime() : false;
  const overdue = next ? next.getTime() < istDayStart(now).getTime() : false;
  const wa = entry.phone ? buildWhatsAppLink(entry.phone, message.split("\n")) : null;
  const tel = telLink(entry.phone);
  // The tick shows the moment WhatsApp is tapped (the row is patched locally).
  const doneToday = contactedTodayLabel(entry.lastFollowUp, now);
  const sentToday = doneToday !== null && entry.lastFollowUp?.channel === "WHATSAPP";

  return (
    <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <button
            type="button"
            onClick={onProfile}
            aria-label={`Open ${entry.businessName}'s profile`}
            className="text-left font-medium [overflow-wrap:anywhere] outline-none hover:underline focus-visible:underline"
          >
            {entry.businessName}
          </button>
          <GatewayBadge label={entry.badge} />
          {doneToday ? (
            <span className="inline-flex h-6 items-center gap-1 rounded-full bg-success/10 px-2 text-[11px] font-semibold text-success">
              <Check aria-hidden className="size-3.5" />
              {doneToday}
            </span>
          ) : null}
          {entry.renewalRequested ? (
            <Link
              href="/admin/requests"
              className="inline-flex h-6 items-center rounded-full bg-primary/10 px-2 text-[11px] font-semibold text-primary hover:bg-primary/15"
            >
              Renewal requested
            </Link>
          ) : null}
          {next && (dueBy || showDue) ? (
            <span
              className={cn(
                "inline-flex h-6 items-center rounded-full px-2 text-[11px] font-semibold",
                overdue ? "bg-destructive/10 text-destructive" : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
              )}
            >
              {overdue ? `Overdue since ${shortIstDate(next)}` : dueBy ? "Due today" : `Due ${shortIstDate(next)}`}
            </span>
          ) : next ? (
            <span className="inline-flex h-6 items-center rounded-full bg-muted px-2 text-[11px] font-medium text-muted-foreground">
              Next contact {shortIstDate(next)}
            </span>
          ) : orderedSinceContact ? (
            <span className="inline-flex h-6 items-center rounded-full bg-success/10 px-2 text-[11px] font-semibold text-success">
              Ordered since last contact
            </span>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {[entry.contactName, entry.city, entry.phone].filter(Boolean).join(" · ")}
        </p>
        <p className="mt-1 flex flex-wrap gap-x-2 text-xs">
          <span className={cn(ended ? "text-destructive" : "text-foreground")}>
            {ends ? `${ended ? "Ended" : "Ends"} ${shortIstDate(ends)}` : "Never expires"}
          </span>
          <span aria-hidden className="text-muted-foreground">
            ·
          </span>
          <span className={cn(entry.lastOrderAt ? "text-muted-foreground" : "text-amber-700 dark:text-amber-300")}>
            {lastOrderLabel(entry.lastOrderAt)}
          </span>
        </p>
        {entry.ordersTotal > 0 ? (
          <p className="mt-0.5 text-xs font-medium text-foreground">
            {plural(entry.ordersTotal, "order")} · {compactRupees(entry.valueTotalPaise)} total
            {entry.orders30 > 0 ? (
              <span className="font-normal text-muted-foreground"> · {entry.orders30} in the last 30 days</span>
            ) : null}
          </p>
        ) : null}
        {entry.cart ? <CartLine cart={entry.cart} now={now} className="mt-1" /> : null}
        {steps}
        {entry.lastFollowUp ? (
          <p className="mt-1.5 flex items-start gap-1.5 rounded-md bg-muted/60 px-2 py-1 text-xs text-foreground">
            <ClipboardList aria-hidden className="mt-px size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {followUpLine(entry.lastFollowUp, now)}
              {entry.followUpCount > 1 ? (
                <span className="text-muted-foreground"> · {plural(entry.followUpCount, "follow-up")}</span>
              ) : null}
              {entry.lastFollowUp.note ? (
                <span className="block text-muted-foreground">“{entry.lastFollowUp.note}”</span>
              ) : null}
            </span>
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 gap-2">
        {wa ? (
          <a
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onWhatsApp(entry)}
            aria-label={
              sentToday
                ? `WhatsApp sent to ${entry.businessName} today. Send again`
                : `Send ${entry.businessName} a WhatsApp reminder`
            }
            className={cn(
              "inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:flex-none",
              sentToday
                ? "border border-[#1f9d55]/40 bg-[#1f9d55]/10 text-[#13723d] hover:bg-[#1f9d55]/15 dark:text-[#4ade80]"
                : "bg-[#1f9d55] text-white hover:bg-[#188a4a]",
            )}
          >
            {sentToday ? <Check aria-hidden className="size-4" /> : <MessageCircle aria-hidden className="size-4" />}
            {sentToday ? "Sent" : "WhatsApp"}
          </a>
        ) : (
          <span className="inline-flex h-10 flex-1 items-center justify-center rounded-lg border border-dashed border-border px-3 text-xs text-muted-foreground sm:flex-none">
            No phone
          </span>
        )}
        {tel ? (
          // Phones: one tap dials AND opens the log form, so it's waiting
          // when the call ends.
          <a
            href={tel}
            onClick={onLog}
            aria-label={`Call ${entry.businessName}`}
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 md:hidden"
          >
            <PhoneCall aria-hidden className="size-4" />
            Call
          </a>
        ) : null}
        <button
          type="button"
          onClick={onLog}
          aria-label={`Log a call with ${entry.businessName}`}
          className={cn(
            "inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 sm:flex-none",
            tel && "hidden md:inline-flex",
          )}
        >
          <PhoneCall aria-hidden className="size-4" />
          Log call
        </button>
      </div>
    </li>
  );
}
