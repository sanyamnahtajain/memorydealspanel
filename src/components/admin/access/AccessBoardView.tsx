"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Copy, MessageCircle, Search } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/common";
import { buildWhatsAppLink } from "@/lib/whatsapp-link";
import {
  compactRupees,
  copyableList,
  lastOrderLabel,
  reminderMessage,
  shortIstDate,
  viewTitle,
  type AccessBoardEntry,
  type AccessView,
} from "@/lib/access-board";

/**
 * The Access board's list: tabs (Kal / Aaj / Is hafte / Renew nahi hua /
 * Sab active), a "Copy list" for the team group, and per shop a WhatsApp
 * button that opens a ready message ("aapka access kal khatam — order karo,
 * 30 din badh jaayega"). Built for a phone: one column, big tap targets.
 */

const TABS: { view: AccessView; label: string }[] = [
  { view: "tomorrow", label: "Kal khatam" },
  { view: "winback", label: "Wapas laao" },
  { view: "today", label: "Aaj khatam" },
  { view: "week", label: "Is hafte" },
  { view: "lapsed", label: "Renew nahi hua" },
  { view: "active", label: "Sab active" },
];

export function AccessBoardView({
  view,
  entries,
  counts,
  now,
}: {
  view: AccessView;
  entries: AccessBoardEntry[];
  counts: Record<AccessView, number>;
  /** Server-captured "now" (epoch ms) so the text matches SSR. */
  now: number;
}) {
  const at = React.useMemo(() => new Date(now), [now]);
  const tabsRef = React.useRef<HTMLElement>(null);
  // Keep the open tab in sight on a phone (the row scrolls sideways).
  React.useEffect(() => {
    const row = tabsRef.current;
    const tab = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row && tab) row.scrollTo?.({ left: Math.max(0, tab.offsetLeft - 16) });
  }, [view]);
  const [copied, setCopied] = React.useState(false);
  const [find, setFind] = React.useState("");

  const q = find.trim().toLowerCase();
  const shown = q
    ? entries.filter((e) => `${e.businessName} ${e.contactName} ${e.city ?? ""}`.toLowerCase().includes(q))
    : entries;

  async function copy() {
    try {
      await navigator.clipboard.writeText(copyableList(view, shown, at));
      setCopied(true);
      toast.success(`List copied — ${shown.length} dukaan. Group mein paste kar do.`);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Copy nahi hua — phir se try karo.");
    }
  }

  return (
    <div className="space-y-4">
      <nav ref={tabsRef} aria-label="Access lists" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
        {TABS.map((t) => {
          const active = t.view === view;
          return (
            <Link
              key={t.view}
              href={`/admin/access?view=${t.view}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:bg-muted",
              )}
            >
              {t.label}
              <span className={cn("text-xs tabular-nums", active ? "text-primary-foreground/80" : "text-muted-foreground")}>
                {counts[t.view]}
              </span>
            </Link>
          );
        })}
      </nav>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">
          {viewTitle(view, at)} <span className="font-normal text-muted-foreground tabular-nums">· {entries.length}</span>
        </h2>
        {entries.length > 0 ? (
          <button
            type="button"
            onClick={copy}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-background px-3.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {copied ? <Check aria-hidden className="size-4 text-success" /> : <Copy aria-hidden className="size-4" />}
            Copy list
          </button>
        ) : null}
      </div>

      {entries.length > 8 ? (
        <div className="relative max-w-sm">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={find}
            onChange={(e) => setFind(e.target.value)}
            placeholder="Dukaan ya city dhundo…"
            aria-label="Find a shop in this list"
            className="h-10 w-full rounded-lg border border-input bg-background pr-3 pl-9 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 md:text-sm"
          />
        </div>
      ) : null}

      {entries.length === 0 ? (
        <EmptyState
          title={view === "lapsed" ? "Sab ne renew kar liya" : "Is list mein koi nahi"}
          description={view === "tomorrow" ? "Kal kisi ka access khatam nahi ho raha." : undefined}
        />
      ) : shown.length === 0 ? (
        <EmptyState illustration="no-results" title={`“${find}” nahi mila`} />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {shown.map((e) => (
            <Row key={e.customerId} entry={e} now={at} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Row({ entry, now }: { entry: AccessBoardEntry; now: Date }) {
  const ends = entry.expiresAt ? new Date(entry.expiresAt) : null;
  const lapsed = ends ? ends.getTime() <= now.getTime() : false;
  const wa = buildWhatsAppLink(entry.phone, reminderMessage(entry, now).split("\n"));
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1">
        <Link
          href={`/admin/customers?q=${encodeURIComponent(entry.businessName)}`}
          className="font-medium [overflow-wrap:anywhere] hover:underline"
        >
          {entry.businessName}
        </Link>
        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {[entry.contactName, entry.city].filter(Boolean).join(" · ")}
        </p>
        <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs">
          <span className={cn(lapsed ? "text-destructive" : "text-foreground")}>
            {ends ? `${lapsed ? "Ended" : "Ends"} ${shortIstDate(ends)}` : "Never expires"}
          </span>
          <span className="text-muted-foreground">·</span>
          <span className={cn(entry.lastOrderAt ? "text-muted-foreground" : "text-amber-700 dark:text-amber-300")}>
            {lastOrderLabel(entry.lastOrderAt)}
            {entry.orders30 > 0 ? ` · ${entry.orders30} in 30 days` : ""}
          </span>
        </p>
        {entry.ordersTotal ? (
          <p className="mt-0.5 text-xs font-medium text-foreground">
            {entry.ordersTotal} {entry.ordersTotal === 1 ? "order" : "orders"} · {compactRupees(entry.valueTotalPaise ?? 0)} total
          </p>
        ) : null}
      </div>
      <a
        href={wa}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`WhatsApp ${entry.businessName} a reminder`}
        className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#1f9d55] px-3.5 text-sm font-semibold text-white outline-none hover:bg-[#188a4a] focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <MessageCircle aria-hidden className="size-4" />
        WhatsApp
      </a>
    </li>
  );
}
