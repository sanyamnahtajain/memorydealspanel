"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check, ClipboardList, Copy, MessageCircle, PhoneCall, Search, X } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/common";
import { Pager } from "@/components/common/Pager";
import { Spinner } from "@/components/ui/spinner";
import { buildWhatsAppLink } from "@/lib/whatsapp-link";
import { copyText } from "@/lib/clipboard";
import {
  ACCESS_VIEWS,
  VIEW_LABEL,
  compactRupees,
  followUpLine,
  istDayStart,
  lastOrderLabel,
  plural,
  reminderMessage,
  shortIstDate,
  viewTitle,
  type AccessBoardEntry,
  type AccessView,
  type ContactFilter,
  type FollowUpSummary,
} from "@/lib/access-board";
import { copyAccessListAction, logFollowUpAction } from "@/server/actions/access-board";

import { CustomerDetailModal, type CustomerDetailSeed } from "@/components/admin/customers/CustomerDetailModal";
import { LogFollowUpSheet, telLink } from "./LogFollowUpSheet";

/**
 * Shop access list: tabs per list, a "Not contacted" filter, server-side
 * search and pages, "Copy list" for the team group, and per shop a WhatsApp
 * reminder (logged automatically) and "Log call". Built phone-first.
 */

export interface AccessBoardViewProps {
  view: AccessView;
  contact: ContactFilter;
  search: string;
  rows: AccessBoardEntry[];
  counts: Record<AccessView, number>;
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  /** Server-captured "now" (epoch ms), so texts match the server render. */
  now: number;
}

const EMPTY_TITLE: Record<AccessView, string> = {
  today: "No access ends today",
  tomorrow: "No access ends tomorrow",
  week: "No access ends this week",
  due: "No follow-ups due",
  winback: "No past buyers to win back",
  lapsed: "No shop lapsed in the last 7 days",
  active: "No shop can see prices right now",
};

export function AccessBoardView(props: AccessBoardViewProps) {
  const { view, contact, search, counts, page, pageCount, total, pageSize } = props;
  const at = React.useMemo(() => new Date(props.now), [props.now]);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  // Follow-ups logged on this screen show at once (the server confirms on refresh).
  const [patched, setPatched] = React.useState<Record<string, FollowUpSummary>>({});
  const [rowsSeen, setRowsSeen] = React.useState(props.rows);
  if (rowsSeen !== props.rows) {
    // Fresh server data already includes what was patched in.
    setRowsSeen(props.rows);
    setPatched({});
  }
  const rows = React.useMemo(
    () =>
      props.rows.map((r) => {
        const f = patched[r.customerId];
        if (!f) return r;
        return {
          ...r,
          lastFollowUp: f,
          followUpCount: r.followUpCount + 1,
          nextFollowUpAt: f.channel === "WHATSAPP" && !f.nextAt ? r.nextFollowUpAt : f.nextAt,
        };
      }),
    [props.rows, patched],
  );

  const [logFor, setLogFor] = React.useState<AccessBoardEntry | null>(null);
  // A new key per opening, so the call form always starts empty.
  const [logKey, setLogKey] = React.useState(0);
  const [profileFor, setProfileFor] = React.useState<CustomerDetailSeed | null>(null);
  const [copying, setCopying] = React.useState(false);
  const [copied, setCopied] = React.useState(false);

  /** URL for a view/filter/search change — page reset, everything else kept. */
  function href(next: { view?: AccessView; contact?: ContactFilter; q?: string }) {
    const sp = new URLSearchParams(params.toString());
    sp.delete("page");
    if (next.view) sp.set("view", next.view);
    if (next.contact) {
      if (next.contact === "all") sp.delete("contact");
      else sp.set("contact", next.contact);
    }
    if (next.q !== undefined) {
      if (next.q) sp.set("q", next.q);
      else sp.delete("q");
    }
    return `${pathname}?${sp.toString()}`;
  }

  // Search: typed text → URL (debounced) → the server filters and pages.
  const [query, setQuery] = React.useState(search);
  const [searchSeen, setSearchSeen] = React.useState(search);
  if (searchSeen !== search) {
    setSearchSeen(search);
    setQuery(search);
  }
  React.useEffect(() => {
    if (query.trim() === search) return;
    const t = setTimeout(() => router.replace(href({ q: query.trim() }), { scroll: false }), 350);
    return () => clearTimeout(t);
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the open tab in sight on a phone (the row scrolls sideways).
  const tabsRef = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    const row = tabsRef.current;
    const tab = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row && tab) row.scrollTo?.({ left: Math.max(0, tab.offsetLeft - 16) });
  }, [view]);

  function onLogged(customerId: string, f: FollowUpSummary) {
    setPatched((p) => ({ ...p, [customerId]: f }));
    router.refresh();
  }

  function onWhatsApp(e: AccessBoardEntry) {
    // Fire-and-forget: the chat opens right away; the log follows.
    logFollowUpAction({ customerId: e.customerId, channel: "WHATSAPP", outcome: "MESSAGED" })
      .then((r) => {
        if (r.ok) onLogged(e.customerId, r.followUp);
        else toast.error(`WhatsApp opened, but it wasn't logged: ${r.error}`);
      })
      .catch(() => toast.error("WhatsApp opened, but it wasn't logged (no connection)."));
  }

  async function copy() {
    setCopying(true);
    // Start the clipboard write inside the tap (Safari needs that), feeding
    // it the list the server is still building.
    const result = copyAccessListAction({ view, contact, search: search || undefined });
    const text = result.then((r) => (r.ok ? r.text : Promise.reject(new Error(r.error))));
    try {
      await copyText(text);
      const r = await result;
      setCopied(true);
      toast.success(`Copied ${plural(r.ok ? r.count : 0, "shop")}. Paste it in the team group.`);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const r = await result.catch(() => null);
      toast.error(
        r === null ? "No connection. Please try again." : !r.ok ? r.error : "Couldn't copy the list. Please try again.",
      );
    } finally {
      setCopying(false);
    }
  }

  return (
    <div className="space-y-4">
      <nav
        ref={tabsRef}
        aria-label="Lists"
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {ACCESS_VIEWS.map((v) => {
          const active = v === view;
          return (
            <Link
              key={v}
              href={href({ view: v })}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:bg-muted",
              )}
            >
              {VIEW_LABEL[v]}
              <span className={cn("text-xs tabular-nums", active ? "text-primary-foreground/80" : "text-muted-foreground")}>
                {counts[v]}
              </span>
            </Link>
          );
        })}
      </nav>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search shop, name, city or phone"
            aria-label="Search shops"
            className="h-10 w-full rounded-lg border border-input bg-background pr-9 pl-9 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 md:text-sm [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery("")}
              className="absolute top-1/2 right-1 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
            >
              <X aria-hidden className="size-4" />
            </button>
          ) : null}
        </div>
        <div role="group" aria-label="Contact filter" className="inline-flex rounded-lg border border-border p-0.5">
          {(["all", "not-contacted"] as const).map((c) => (
            <Link
              key={c}
              href={href({ contact: c })}
              aria-current={contact === c ? "true" : undefined}
              className={cn(
                "inline-flex h-9 items-center rounded-md px-3 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                contact === c ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {c === "all" ? "All" : "Not contacted"}
            </Link>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">
          {viewTitle(view, at)} <span className="font-normal text-muted-foreground tabular-nums">· {total}</span>
        </h2>
        {total > 0 ? (
          <button
            type="button"
            onClick={copy}
            disabled={copying}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-background px-3.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
          >
            {copying ? (
              <Spinner className="size-4" />
            ) : copied ? (
              <Check aria-hidden className="size-4 text-success" />
            ) : (
              <Copy aria-hidden className="size-4" />
            )}
            Copy list
          </button>
        ) : null}
      </div>

      {rows.length === 0 ? (
        <EmptyState
          illustration={search ? "no-results" : "empty-box"}
          title={search ? `No shops match “${search}”` : EMPTY_TITLE[view]}
          description={contact === "not-contacted" && !search ? "Everyone here was contacted in the last 7 days." : undefined}
        />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {rows.map((e) => (
            <Row
              key={e.customerId}
              entry={e}
              now={at}
              view={view}
              onWhatsApp={onWhatsApp}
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
      )}

      {pageCount > 1 ? <Pager page={page} pageCount={pageCount} total={total} pageSize={pageSize} /> : null}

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
    </div>
  );
}

function Row({
  entry,
  now,
  view,
  onWhatsApp,
  onLog,
  onProfile,
}: {
  entry: AccessBoardEntry;
  now: Date;
  view: AccessView;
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
  const wa = entry.phone ? buildWhatsAppLink(entry.phone, reminderMessage(entry, now).split("\n")) : null;
  const tel = telLink(entry.phone);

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
          {entry.renewalRequested ? (
            <Link
              href="/admin/requests"
              className="inline-flex h-6 items-center rounded-full bg-primary/10 px-2 text-[11px] font-semibold text-primary hover:bg-primary/15"
            >
              Renewal requested
            </Link>
          ) : null}
          {next && (dueBy || view === "due") ? (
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
            aria-label={`Send ${entry.businessName} a WhatsApp reminder`}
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
