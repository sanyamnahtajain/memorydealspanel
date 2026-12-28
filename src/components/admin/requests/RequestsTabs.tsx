"use client";

import * as React from "react";
import {
  MapPinIcon,
  PhoneIcon,
  ReceiptIcon,
  UserIcon,
  Search as SearchIcon,
  X as XIcon,
} from "lucide-react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Undo2, RefreshCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ExpiryDial,
  expiryValueToInput,
  type ExpiryValue,
} from "@/components/admin/ExpiryDial";
import { DEFAULT_ACCESS_EXPIRY_DAYS } from "@/lib/constants";
import { extendAccessAction } from "@/server/actions/access";
import { RemoveAccessButton } from "@/components/admin/requests/RemoveAccessButton";
import type { AccessReview } from "@/lib/access-review";
import {
  OrderValueLine,
  ReviewLevelPill,
  AccessReviewLine,
  AccessReviewNotice,
  ShopSignals,
  OverrideReasonField,
  useApprovalGuard,
} from "@/components/admin/requests/AccessReview";
import { unsnoozeAccessAction } from "@/server/actions/access";
import { EmptyState, StatusChip, Pager } from "@/components/common";
import {
  ApprovalSwipeDeck,
  pendingRequestSeed,
  type PendingRequest,
} from "@/components/admin/requests/ApprovalSwipeDeck";
import { ViewCustomerButton } from "@/components/admin/requests/ViewCustomerButton";
import { WhatsAppChatButton } from "@/components/admin/requests/WhatsAppChatButton";
import {
  CustomerDetailModal,
  type CustomerDetailSeed,
} from "@/components/admin/customers/CustomerDetailModal";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export interface DecidedRequest {
  id: string;
  customerId: string;
  /** Can see prices right now. */
  liveAccess: boolean;
  /** When that access ends (ISO); null = no end date (or no access). */
  liveUntil: string | null;
  businessName: string;
  contactName: string;
  phone: string;
  gstNumber: string | null;
  city: string | null;
  status: "APPROVED" | "REJECTED";
  reason: string | null;
  /** ISO timestamp of the decision. */
  decidedAt: string | null;
  createdAt: string;
  /** The shop's order history now (orders, lifetime value, verdict). */
  review?: AccessReview | null;
}

/** A customer in the Renewals queue: access expired, or expiring soon. */
export interface RenewalItem {
  customerId: string;
  businessName: string;
  contactName: string;
  phone: string;
  city: string | null;
  /** ISO effective/last expiry (null for a legacy grant with no date). */
  expiresAt: string | null;
  state: "expiring" | "expired";
  /** Order + approval history and its verdict (see lib/access-review). */
  review?: AccessReview | null;
}

export interface RequestsTabsProps {
  pending: PendingRequest[];
  /** Skipped requests parked for later review (T: snooze). */
  snoozed: PendingRequest[];
  decided: DecidedRequest[];
  /** 1-based current page of the decided history. */
  decidedPage: number;
  /** Total pages of decided history. */
  decidedPageCount: number;
  /** Total decided requests. */
  decidedTotal: number;
  /** Page size used for the decided range summary. */
  decidedPageSize: number;
  /** URL param name that drives the decided-tab pagination. */
  decidedPageParam: string;
  /** Current server-side search query (drives all three tabs). */
  query: string;
  /** Approved/Rejected sub-filter for the decided history. */
  decidedStatus: "all" | "approved" | "rejected";
  /** Expired / expiring-soon customers for the Renewals tab. */
  renewals: RenewalItem[];
}

const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

/**
 * Client tab switcher for the Requests queue: the live review surface
 * (swipe deck / list) under "Pending", and a read-only history under
 * "Decided". Kept client-side so switching tabs is instant and the deck's
 * optimistic state survives tab changes.
 */
export function RequestsTabs({
  pending,
  snoozed,
  decided,
  decidedPage,
  decidedPageCount,
  decidedTotal,
  decidedPageSize,
  decidedPageParam,
  query,
  decidedStatus,
  renewals,
}: RequestsTabsProps) {
  const searching = query.trim().length > 0;

  /**
   * Which tab to open.
   *
   * THE BUG THIS FIXES: the search filters all four queues, but an admin only
   * ever sees the active one — which defaults to Pending. Searching for a
   * customer sitting in Later, Renewals or Decided showed an empty Pending
   * tab, so staff reported "search doesn't find people". It was finding them;
   * it was showing the wrong tab.
   *
   * While a search is running we therefore open the first queue that actually
   * has a match. `key={query}` below re-applies this whenever the query
   * changes, while still letting the admin switch tabs by hand afterwards.
   */
  const decidedCount = query ? decidedTotal : 0;
  const searchTab =
    pending.length > 0
      ? "pending"
      : snoozed.length > 0
        ? "later"
        : renewals.length > 0
          ? "renewals"
          : decidedTotal > 0
            ? "decided"
            : "pending";
  // When the URL carries a decided-tab page (>1), the admin was browsing the
  // history — open that tab so navigation lands where they expect.
  const initialTab = searching
    ? searchTab
    : decidedPage > 1
      ? "decided"
      : "pending";

  return (
    <div className="space-y-5">
      <RequestsSearch initial={query} decidedPageParam={decidedPageParam} />
      {searching ? (
        <p className="text-xs text-muted-foreground">
          Showing matches in every list. The number on each tab is how many
          were found there.
        </p>
      ) : null}
      <Tabs key={query} defaultValue={initialTab} className="w-full">
      {/* Full width with equal-width tabs, and the label/padding scaled down
          on small screens: all four names must stay readable on a phone
          rather than overflowing off the right edge. */}
      <TabsList className="h-auto w-full">
        <TabsTrigger value="pending" className="min-w-0 flex-1 flex-col gap-0.5 px-1 py-1 text-xs min-[360px]:flex-row min-[360px]:gap-0 sm:px-1.5 sm:text-sm">
          Pending
          <TabCount
            count={pending.length}
            show={searching || pending.length > 0}
            className="bg-primary text-primary-foreground"
          />
        </TabsTrigger>
        <TabsTrigger value="later" className="min-w-0 flex-1 flex-col gap-0.5 px-1 py-1 text-xs min-[360px]:flex-row min-[360px]:gap-0 sm:px-1.5 sm:text-sm">
          Later
          <TabCount
            count={snoozed.length}
            show={searching || snoozed.length > 0}
            className="bg-muted text-muted-foreground"
          />
        </TabsTrigger>
        <TabsTrigger value="renewals" className="min-w-0 flex-1 flex-col gap-0.5 px-1 py-1 text-xs min-[360px]:flex-row min-[360px]:gap-0 sm:px-1.5 sm:text-sm">
          Renewals
          <TabCount
            count={renewals.length}
            show={searching || renewals.length > 0}
            className="bg-amber-500/15 text-amber-700 dark:text-amber-300"
          />
        </TabsTrigger>
        <TabsTrigger value="decided" className="min-w-0 flex-1 flex-col gap-0.5 px-1 py-1 text-xs min-[360px]:flex-row min-[360px]:gap-0 sm:px-1.5 sm:text-sm">
          Decided
          {/* Decided carried NO badge at all before, so a customer found only
              in the history was invisible from every other tab. */}
          <TabCount
            count={decidedCount}
            show={searching}
            className="bg-muted text-muted-foreground"
          />
        </TabsTrigger>
      </TabsList>

      <TabsContent value="pending" className="mt-6">
        <ApprovalSwipeDeck requests={pending} searching={searching} />
      </TabsContent>

      <TabsContent value="later" className="mt-6">
        <SnoozedList requests={snoozed} searching={searching} />
      </TabsContent>

      <TabsContent value="renewals" className="mt-6">
        <RenewalsList items={renewals} searching={searching} />
      </TabsContent>

      <TabsContent value="decided" className="mt-6 space-y-4">
        <DecidedStatusFilter
          value={decidedStatus}
          decidedPageParam={decidedPageParam}
        />
        <DecidedList requests={decided} searching={searching} />
        {decidedTotal > 0 ? (
          <Pager
            page={decidedPage}
            pageCount={decidedPageCount}
            total={decidedTotal}
            pageSize={decidedPageSize}
            paramName={decidedPageParam}
          />
        ) : null}
      </TabsContent>
      </Tabs>
    </div>
  );
}


/**
 * The number beside a tab label. While a search is running every tab shows
 * its count — including a zero — because "0 here, 3 there" is exactly the
 * information an admin needs to find the person they searched for.
 */
function TabCount({
  count,
  show,
  className,
}: {
  count: number;
  show: boolean;
  className?: string;
}) {
  if (!show) return null;
  return (
    <span
      className={cn(
        // Under the label on the narrowest phones (320px), beside it above that.
        "inline-flex h-4.5 min-w-4.5 shrink-0 min-[360px]:ml-1 items-center justify-center rounded-full px-1 text-[10px] leading-none font-semibold tabular-nums sm:h-5 sm:min-w-5 sm:px-1.5 sm:text-[11px]",
        className,
      )}
    >
      {count}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Search + decided filter (URL-driven, server-side)                   */
/* ------------------------------------------------------------------ */

/**
 * Free-text search that drives the whole page. Debounced so a fast typist
 * doesn't fire a request per keystroke; writes `?q=` (and clears the decided
 * page) via a REPLACE so it doesn't spam the history stack. Because this is a
 * soft navigation, the client `Tabs` keep their active tab across searches.
 */
function RequestsSearch({
  initial,
  decidedPageParam,
}: {
  initial: string;
  decidedPageParam: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [value, setValue] = React.useState(initial);
  const focusedRef = React.useRef(false);

  // Re-sync when the URL query changes from ELSEWHERE (back button, cleared
  // filter) — but never while the field is focused, or the debounced round-trip
  // would clobber characters the user is still typing. Done in an effect so the
  // focus ref is read outside render.
  React.useEffect(() => {
    if (!focusedRef.current) setValue(initial);
  }, [initial]);

  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const commit = React.useCallback(
    (next: string) => {
      const params = new URLSearchParams(searchParams.toString());
      const trimmed = next.trim();
      if (trimmed) params.set("q", trimmed);
      else params.delete("q");
      params.delete(decidedPageParam); // a new search resets decided paging
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, searchParams, decidedPageParam],
  );

  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function onChange(next: string) {
    setValue(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => commit(next), 300);
  }

  function clear() {
    if (timer.current) clearTimeout(timer.current);
    setValue("");
    commit("");
  }

  return (
    <div className="relative">
      <SearchIcon
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => {
          focusedRef.current = true;
        }}
        onBlur={() => {
          focusedRef.current = false;
        }}
        placeholder="Search all requests — business, contact, phone, city or GSTIN"
        aria-label="Search all access requests"
        className="h-10 w-full rounded-lg border border-input bg-transparent pr-9 pl-9 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      />
      {value && (
        <button
          type="button"
          onClick={clear}
          aria-label="Clear search"
          className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <XIcon className="size-4" aria-hidden />
        </button>
      )}
    </div>
  );
}

/** Approved / Rejected sub-filter chips for the decided history. */
function DecidedStatusFilter({
  value,
  decidedPageParam,
}: {
  value: "all" | "approved" | "rejected";
  decidedPageParam: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function setStatus(next: "all" | "approved" | "rejected") {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "all") params.delete("ds");
    else params.set("ds", next);
    params.delete(decidedPageParam); // changing the filter resets paging
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const options = [
    { key: "all", label: "All" },
    { key: "approved", label: "Approved" },
    { key: "rejected", label: "Rejected" },
  ] as const;

  return (
    <div className="flex items-center gap-2" role="group" aria-label="Filter by decision">
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          onClick={() => setStatus(option.key)}
          aria-pressed={value === option.key}
          className={cn(
            "rounded-full border px-3 py-1 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
            value === option.key
              ? "border-primary bg-primary/10 font-medium text-primary"
              : "border-border text-muted-foreground hover:bg-accent/50 hover:text-foreground",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Decided history                                                     */
/* ------------------------------------------------------------------ */

function DecidedList({
  requests,
  searching,
}: {
  requests: DecidedRequest[];
  searching: boolean;
}) {
  if (requests.length === 0) {
    return (
      <EmptyState
        illustration="empty-box"
        title={searching ? "No matches" : "No decisions yet"}
        description={
          searching
            ? "No decided requests match your search."
            : "Approved and rejected requests will appear here."
        }
      />
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <ul className="divide-y divide-border">
        {requests.map((request) => (
          <li
            key={request.id}
            className="flex flex-wrap items-start gap-x-4 gap-y-2 p-4"
          >
            <div className="min-w-0 flex-1 basis-64">
              <div className="flex items-center gap-2">
                <h3 className="truncate font-medium text-foreground">
                  {request.businessName}
                </h3>
                <StatusChip
                  variant={
                    request.status === "APPROVED" ? "approved" : "rejected"
                  }
                />
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <UserIcon className="size-3.5" aria-hidden />
                  {request.contactName}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <PhoneIcon className="size-3.5" aria-hidden />
                  {request.phone}
                </span>
                {request.city && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPinIcon className="size-3.5" aria-hidden />
                    {request.city}
                  </span>
                )}
                {request.gstNumber && (
                  <span className="inline-flex items-center gap-1.5">
                    <ReceiptIcon className="size-3.5" aria-hidden />
                    {request.gstNumber}
                  </span>
                )}
              </div>
              {request.reason && (
                <p className="mt-1.5 text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">Reason:</span>{" "}
                  {request.reason}
                </p>
              )}
              {request.review ? (
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  <OrderValueLine review={request.review} />
                  <ReviewLevelPill level={request.review.level} />
                </div>
              ) : null}
              <p
                className={cn(
                  "mt-1.5 text-xs font-medium",
                  request.liveAccess
                    ? "text-success"
                    : request.review?.history.removedAt
                      ? "text-destructive"
                      : "text-muted-foreground",
                )}
              >
                {request.liveAccess
                  ? request.liveUntil
                    ? `Prices open until ${dateFormatter.format(new Date(request.liveUntil))}`
                    : "Prices open (no end date)"
                  : request.review?.history.removedAt
                    ? request.review.headline // "Access removed on 4 Dec — Payment pending."
                    : "Prices closed now"}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <WhatsAppChatButton phone={request.phone} businessName={request.businessName} />
                {request.liveAccess ? (
                  <RemoveAccessButton customerId={request.customerId} businessName={request.businessName} />
                ) : null}
              </div>
            </div>
            <p className="shrink-0 text-xs text-muted-foreground">
              {request.status === "APPROVED" ? "Approved" : "Rejected"}{" "}
              {request.decidedAt
                ? dateFormatter.format(new Date(request.decidedAt))
                : dateFormatter.format(new Date(request.createdAt))}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Later (snoozed) list                                                */
/* ------------------------------------------------------------------ */

function SnoozedList({
  requests,
  searching,
}: {
  requests: PendingRequest[];
  searching: boolean;
}) {
  const router = useRouter();
  const [pendingId, setPendingId] = React.useState<string | null>(null);
  // One profile modal for the whole list, driven by the selected seed.
  const [detailFor, setDetailFor] = React.useState<CustomerDetailSeed | null>(
    null,
  );

  if (requests.length === 0) {
    return (
      <p className="rounded-xl border border-border bg-muted/30 px-4 py-6 text-center text-sm text-muted-foreground">
        {searching
          ? "No parked requests match your search."
          : "Nothing parked for later — skip a request from the queue and it lands here to review whenever you're ready."}
      </p>
    );
  }

  async function moveBack(request: PendingRequest) {
    setPendingId(request.id);
    try {
      const res = await unsnoozeAccessAction({ requestId: request.id });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`${request.businessName} is back in the queue.`);
      router.refresh();
    } finally {
      setPendingId(null);
    }
  }

  return (
    <>
      <ul className="flex flex-col gap-2">
        {requests.map((request) => (
          <li
            key={request.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">
                {request.businessName}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {request.contactName} · {request.phone}
                {request.city ? ` · ${request.city}` : ""}
                {request.gstNumber ? ` · GST ${request.gstNumber}` : ""}
              </p>
              <p className="mt-0.5 text-[0.7rem] text-muted-foreground">
                Requested {dateFormatter.format(new Date(request.createdAt))}
              </p>
              {request.review ? (
                <>
                  <AccessReviewLine review={request.review} className="mt-2" />
                  <ShopSignals history={request.review?.history} className="mt-1.5" />
                </>
              ) : null}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <WhatsAppChatButton phone={request.phone} businessName={request.businessName} />
              <ViewCustomerButton
                businessName={request.businessName}
                onClick={() => setDetailFor(pendingRequestSeed(request))}
              />
              <Button
                variant="outline"
                size="sm"
                disabled={pendingId === request.id}
                onClick={() => void moveBack(request)}
                className="shrink-0"
              >
                <Undo2 aria-hidden className="size-3.5" />
                {pendingId === request.id ? "Moving…" : "Move back to queue"}
              </Button>
            </div>
          </li>
        ))}
      </ul>

      <CustomerDetailModal
        key={detailFor?.id ?? "closed"}
        customer={detailFor}
        open={detailFor !== null}
        onOpenChange={(open) => {
          if (!open) setDetailFor(null);
        }}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Renewals (expired / expiring-soon access)                           */
/* ------------------------------------------------------------------ */

/** "in 3 days" / "today" / "5 days ago" for the expiry chip. */
function relativeDays(iso: string): { label: string; days: number } {
  const days = Math.round((new Date(iso).getTime() - Date.now()) / 86_400_000);
  if (days > 0) return { label: `in ${days} day${days === 1 ? "" : "s"}`, days };
  if (days === 0) return { label: "today", days };
  return { label: `${-days} day${days === -1 ? "" : "s"} ago`, days };
}

/**
 * What a renewal row knows about its customer, in `CustomerDetailModal`'s seed
 * shape. Only the id matters; the rest paints the modal until the real profile
 * lands. A renewal carries no GSTIN or email, so those are simply absent.
 */
function renewalSeed(item: RenewalItem): CustomerDetailSeed {
  return {
    id: item.customerId,
    businessName: item.businessName,
    contactName: item.contactName,
    phone: item.phone,
    city: item.city,
    status: item.state === "expired" ? "EXPIRED" : "APPROVED",
    priceAccess: item.state === "expiring",
    expiresAt: item.expiresAt,
  };
}

/**
 * The Renewals queue: customers whose access is EXPIRED or lapses within the
 * window, each with a one-tap Renew (ExpiryDial → extendAccessAction — the
 * same audited path the customers table uses).
 */
function RenewalsList({
  items,
  searching,
}: {
  items: RenewalItem[];
  searching: boolean;
}) {
  const router = useRouter();
  const [renewing, setRenewing] = React.useState<RenewalItem | null>(null);
  const [expiry, setExpiry] = React.useState<ExpiryValue>({
    kind: "days",
    days: DEFAULT_ACCESS_EXPIRY_DAYS,
  });
  const [busy, startTransition] = React.useTransition();
  const guard = useApprovalGuard(renewing?.review, renewing?.customerId ?? null);
  // One profile modal for the whole list, driven by the selected seed.
  const [detailFor, setDetailFor] = React.useState<CustomerDetailSeed | null>(
    null,
  );

  // Reset the dial per customer (render-phase, keyed on identity).
  const [dialogFor, setDialogFor] = React.useState<string | null>(null);
  if ((renewing?.customerId ?? null) !== dialogFor) {
    setDialogFor(renewing?.customerId ?? null);
    if (renewing) setExpiry({ kind: "days", days: DEFAULT_ACCESS_EXPIRY_DAYS });
  }

  function confirmRenew() {
    const item = renewing;
    if (!item || !guard.canConfirm) return;
    const override = guard.override;
    startTransition(async () => {
      const res = await extendAccessAction({
        customerId: item.customerId,
        expiry: expiryValueToInput(expiry),
        override,
      });
      if (!res.ok) {
        toast.error(`Couldn't renew ${item.businessName}`, { description: res.error });
        return;
      }
      toast.success(`Renewed access for ${item.businessName}.`);
      setRenewing(null);
      router.refresh();
    });
  }

  if (items.length === 0) {
    return (
      <EmptyState
        illustration="empty-box"
        title={searching ? "No matches" : "No renewals due"}
        description={
          searching
            ? "No expiring or expired customers match your search."
            : "Nobody's access is expiring soon — customers land here 14 days before they lapse, and stay until renewed."
        }
      />
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <ul className="divide-y divide-border">
        {items.map((item) => {
          const rel = item.expiresAt ? relativeDays(item.expiresAt) : null;
          return (
            <li
              key={item.customerId}
              className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4"
            >
              <div className="min-w-0 flex-1 basis-64">
                <div className="flex items-center gap-2">
                  <h3 className="truncate font-medium text-foreground">
                    {item.businessName}
                  </h3>
                  {item.state === "expired" ? (
                    <StatusChip variant="expired" />
                  ) : (
                    <span className="inline-flex items-center rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                      Expires {rel?.label ?? "soon"}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <UserIcon className="size-3.5" aria-hidden />
                    {item.contactName}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <PhoneIcon className="size-3.5" aria-hidden />
                    {item.phone}
                  </span>
                  {item.city && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPinIcon className="size-3.5" aria-hidden />
                      {item.city}
                    </span>
                  )}
                  {item.state === "expired" && rel ? (
                    <span>Expired {rel.label}</span>
                  ) : null}
                </div>
                {item.review ? (
                  <>
                    <AccessReviewLine review={item.review} className="mt-2" showNow={false} />
                    <ShopSignals history={item.review?.history} className="mt-1.5" />
                  </>
                ) : null}
              </div>
              <div className="flex max-w-full flex-wrap items-center gap-2">
                <WhatsAppChatButton phone={item.phone} businessName={item.businessName} />
                <ViewCustomerButton
                  businessName={item.businessName}
                  onClick={() => setDetailFor(renewalSeed(item))}
                />
                {item.state === "expiring" ? (
                  <RemoveAccessButton customerId={item.customerId} businessName={item.businessName} />
                ) : null}
                <Button
                  size="sm"
                  className="shrink-0"
                  onClick={() => setRenewing(item)}
                >
                  <RefreshCcw aria-hidden className="size-3.5" />
                  Renew
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      <Dialog open={renewing !== null} onOpenChange={(open) => { if (!open) setRenewing(null); }}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Renew access</DialogTitle>
            <DialogDescription>
              {renewing
                ? `Choose how long ${renewing.businessName} keeps seeing prices. Time stacks onto any remaining validity.`
                : null}
            </DialogDescription>
          </DialogHeader>
          {renewing?.review ? (
            <AccessReviewNotice review={renewing.review} showNow={false} />
          ) : null}
          {guard.held ? (
            <OverrideReasonField
              id="renew-override-reason"
              value={guard.reason}
              onChange={guard.setReason}
              disabled={busy}
            />
          ) : null}
          <div className="py-2">
            <ExpiryDial value={expiry} onChange={setExpiry} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenewing(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              onClick={confirmRenew}
              disabled={busy || !guard.canConfirm}
              variant={guard.held ? "outline" : "default"}
            >
              <RefreshCcw aria-hidden className="size-3.5" />
              {busy
                ? "Renewing…"
                : guard.held
                  ? "Renew anyway"
                  : renewing?.review?.level === "watch"
                    ? "Renew again"
                    : "Renew access"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CustomerDetailModal
        key={detailFor?.id ?? "closed"}
        customer={detailFor}
        open={detailFor !== null}
        onOpenChange={(open) => {
          if (!open) setDetailFor(null);
        }}
      />
    </div>
  );
}
