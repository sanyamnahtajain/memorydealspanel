"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check, Copy, Search, X } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/common";
import { Pager } from "@/components/common/Pager";
import { Spinner } from "@/components/ui/spinner";
import { copyText } from "@/lib/clipboard";
import {
  ACCESS_VIEWS,
  VIEW_LABEL,
  plural,
  viewTitle,
  type AccessBoardEntry,
  type AccessView,
  type ContactFilter,
} from "@/lib/access-board";
import { accessMessage, type MessageKit } from "@/lib/message-templates";
import { copyAccessListAction } from "@/server/actions/access-board";

import { CountTabs } from "./CountTabs";
import { ShopList } from "./ShopList";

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
  /** Texts for the WhatsApp buttons. */
  kit: MessageKit;
  /** Server-captured "now" (epoch ms), so texts match the server render. */
  now: number;
}

const EMPTY_TITLE: Record<AccessView, string> = {
  today: "No access ends today",
  tomorrow: "No access ends tomorrow",
  week: "No access ends this week",
  due: "No follow-ups due",
  carts: "No carts are waiting",
  winback: "No past buyers to win back",
  lapsed: "No shop lapsed in the last 7 days",
  active: "No shop can see prices right now",
};

export function AccessBoardView(props: AccessBoardViewProps) {
  const { view, contact, search, rows, counts, page, pageCount, total, pageSize } = props;
  const at = React.useMemo(() => new Date(props.now), [props.now]);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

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
      <CountTabs
        label="Lists"
        tabs={ACCESS_VIEWS.map((v) => ({ key: v, label: VIEW_LABEL[v], count: counts[v], href: href({ view: v }) }))}
        active={view}
      />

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
        <ShopList rows={rows} now={at} showDue={view === "due"} message={(e, now) => accessMessage(props.kit, e, now)} />
      )}

      {pageCount > 1 ? <Pager page={page} pageCount={pageCount} total={total} pageSize={pageSize} /> : null}
    </div>
  );
}
