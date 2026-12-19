import { AUTO_RENEW_ON_ORDER, CONTACT } from "@/lib/constants";

/**
 * Shop access board — the team's daily follow-up list: which shops can see
 * prices, whose access ends today / tomorrow / this week, who lapsed, which
 * past buyers to win back, and which follow-ups are due.
 *
 * This module is PURE (no DB, no clock): the IST day windows each list is cut
 * from, the WhatsApp / copy texts, and the follow-up labels. The server
 * service turns the windows into one MongoDB aggregation, so lists stay fast
 * however many shops and orders there are.
 */

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */

export const ACCESS_VIEWS = ["today", "tomorrow", "week", "due", "winback", "lapsed", "active"] as const;
export type AccessView = (typeof ACCESS_VIEWS)[number];

export const DEFAULT_ACCESS_VIEW: AccessView = "tomorrow";

export function parseAccessView(raw: string | undefined | null): AccessView {
  return (ACCESS_VIEWS as readonly string[]).includes(raw ?? "") ? (raw as AccessView) : DEFAULT_ACCESS_VIEW;
}

export const VIEW_LABEL: Record<AccessView, string> = {
  today: "Ends today",
  tomorrow: "Ends tomorrow",
  week: "This week",
  due: "Follow-ups due",
  winback: "Win back",
  lapsed: "Recently lapsed",
  active: "All active",
};

/** Contact filter inside a view. */
export const CONTACT_FILTERS = ["all", "not-contacted"] as const;
export type ContactFilter = (typeof CONTACT_FILTERS)[number];

export function parseContactFilter(raw: string | undefined | null): ContactFilter {
  return raw === "not-contacted" ? "not-contacted" : "all";
}

/** A shop counts as "contacted" when the team reached out this recently. */
export const CONTACTED_WITHIN_DAYS = 7;
/** "Recently lapsed" = access ended within this many IST days. */
export const LAPSED_LOOKBACK_DAYS = 7;
/** "This week" = ending 2..WEEK_DAYS IST days from today. */
export const WEEK_DAYS = 7;
/** Rows per page. */
export const ACCESS_PAGE_SIZE = 50;
/** Most lines a copied list will hold. */
export const COPY_LIST_MAX = 500;
/** A second WhatsApp tap to the same shop by the same person within this many minutes is not logged again. */
export const WHATSAPP_REPEAT_MINUTES = 10;

/* ------------------------------------------------------------------ */
/* IST calendar windows                                                */
/* ------------------------------------------------------------------ */

/** India Standard Time is a fixed UTC+05:30 — no DST. */
const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const DAY_MS = 86_400_000;

/** Midnight IST at the start of the IST day `at` falls on, plus `days`. */
export function istDayStart(at: Date, days = 0): Date {
  const istMidnight = Math.floor((at.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS;
  return new Date(istMidnight - IST_OFFSET_MS + days * DAY_MS);
}

/**
 * The expiry window a view is cut from, as (from, to]: a shop belongs when
 * its access end — the latest expiry among its live grants — falls inside.
 * `null` bounds are open; `includeNever` adds never-expiring access.
 */
export function viewWindow(
  view: Exclude<AccessView, "due">,
  now: Date,
): { from: Date | null; to: Date | null; includeNever: boolean } {
  switch (view) {
    case "today":
      return { from: now, to: istDayStart(now, 1), includeNever: false };
    case "tomorrow":
      return { from: istDayStart(now, 1), to: istDayStart(now, 2), includeNever: false };
    case "week":
      return { from: istDayStart(now, 2), to: istDayStart(now, WEEK_DAYS + 1), includeNever: false };
    case "lapsed":
      return { from: istDayStart(now, -LAPSED_LOOKBACK_DAYS), to: now, includeNever: false };
    case "winback":
      return { from: null, to: now, includeNever: false };
    case "active":
      return { from: now, to: null, includeNever: true };
  }
}

/* ------------------------------------------------------------------ */
/* Rows                                                                */
/* ------------------------------------------------------------------ */

export const FOLLOW_UP_OUTCOMES = ["MESSAGED", "NO_ANSWER", "WILL_ORDER", "CALL_BACK", "NOT_INTERESTED", "OTHER"] as const;
export type FollowUpOutcomeKey = (typeof FOLLOW_UP_OUTCOMES)[number];
export const FOLLOW_UP_CHANNELS = ["WHATSAPP", "CALL", "GROUP", "NOTE"] as const;
export type FollowUpChannelKey = (typeof FOLLOW_UP_CHANNELS)[number];

export const CHANNEL_LABEL: Record<FollowUpChannelKey, string> = {
  WHATSAPP: "WhatsApp",
  CALL: "Call",
  GROUP: "Group message",
  NOTE: "Note",
};

/** Messages we send: they don't answer a planned call-back, and a repeat tap
 *  within minutes is the same message. */
export const isOutgoing = (c: FollowUpChannelKey): boolean => c === "WHATSAPP" || c === "GROUP";

/** One-tap notes for what shops usually say on the phone. */
export const QUICK_NOTES = [
  "Will order this week",
  "Wants the new stock list",
  "Price is high",
  "Model not available",
  "Delivery problem",
  "Quality problem",
  "Shop busy, call later",
  "Has stock already",
] as const;

export const OUTCOME_LABEL: Record<FollowUpOutcomeKey, string> = {
  MESSAGED: "WhatsApp sent",
  NO_ANSWER: "No answer",
  WILL_ORDER: "Will order",
  CALL_BACK: "Call back later",
  NOT_INTERESTED: "Not interested",
  OTHER: "Other",
};

/** Outcomes a staff member picks when logging a call, in the order shown. */
export const CALL_OUTCOMES: readonly FollowUpOutcomeKey[] = ["WILL_ORDER", "CALL_BACK", "NO_ANSWER", "NOT_INTERESTED", "OTHER"];

/** Outcomes that ask for a next-contact date (with a sensible default). */
export const NEXT_DATE_DEFAULT_DAYS: Partial<Record<FollowUpOutcomeKey, number>> = {
  CALL_BACK: 1,
  NO_ANSWER: 1,
};

export interface FollowUpSummary {
  channel: FollowUpChannelKey;
  outcome: FollowUpOutcomeKey;
  adminName: string;
  note: string | null;
  /** ISO. */
  at: string;
  /** ISO — when to contact again. */
  nextAt: string | null;
}

/** What a shop has waiting in its cart, at today's list price. */
export interface CartSummary {
  valuePaise: number;
  /** Cart lines (different products), not pieces. */
  lines: number;
  /** ISO — when the shop last changed its cart. */
  updatedAt: string;
}

export interface AccessBoardEntry {
  customerId: string;
  businessName: string;
  contactName: string;
  city: string | null;
  /** Null when the shop has no usable phone number. */
  phone: string | null;
  /** ISO; null = never expires. */
  expiresAt: string | null;
  /** Non-cancelled orders: all time, last 30 days, total payable, last placed. */
  ordersTotal: number;
  orders30: number;
  valueTotalPaise: number;
  lastOrderAt: string | null;
  /** Null when the cart is empty (or nothing in it can be bought any more). */
  cart: CartSummary | null;
  /** A renewal request is waiting (pending or parked for later). */
  renewalRequested: boolean;
  /** The latest follow-up, and how many there were in all. */
  lastFollowUp: FollowUpSummary | null;
  followUpCount: number;
  /** ISO — the next contact the team planned, if any. */
  nextFollowUpAt: string | null;
}

/* ------------------------------------------------------------------ */
/* Text                                                                */
/* ------------------------------------------------------------------ */

const DATE_FMT = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/** "19 Dec" in IST. */
export function shortIstDate(at: Date): string {
  return DATE_FMT.format(at);
}

/** Whole IST calendar days from `now` to `at` (0 = same day, negative = past). */
export function istDaysUntil(at: Date, now: Date): number {
  return Math.round((istDayStart(at).getTime() - istDayStart(now).getTime()) / DAY_MS);
}

/** "today" / "tomorrow (19 Dec)" / "on 22 Dec". */
export function endsPhrase(at: Date, now: Date): string {
  const days = istDaysUntil(at, now);
  if (days <= 0) return "today";
  if (days === 1) return `tomorrow (${shortIstDate(at)})`;
  return `on ${shortIstDate(at)}`;
}

/**
 * The WhatsApp message for one shop, in plain English: ending soon → the
 * order-renews-access rule; ended → the renew link; never-expiring → a
 * new-stock nudge.
 */
export function reminderMessage(entry: Pick<AccessBoardEntry, "contactName" | "expiresAt">, now: Date): string {
  const name = entry.contactName.trim() || "there";
  const site = CONTACT.website;
  if (!entry.expiresAt) {
    return [`Hello ${name},`, `New stock is live on The Memory Deals. Take a look: ${site}`].join("\n");
  }
  const at = new Date(entry.expiresAt);
  if (at.getTime() <= now.getTime()) {
    return [
      `Hello ${name},`,
      `Your wholesale price access on The Memory Deals ended on ${shortIstDate(at)}.`,
      `Renew it here to see prices and order again: ${site}/account/renew`,
    ].join("\n");
  }
  return [
    `Hello ${name},`,
    `Your wholesale price access on The Memory Deals ends ${endsPhrase(at, now)}.`,
    `Place an order before then and your access is extended by ${AUTO_RENEW_ON_ORDER.EXTEND_DAYS} days automatically.`,
    site,
  ].join("\n");
}

/** Heading for a view, with the date where it helps. */
export function viewTitle(view: AccessView, now: Date): string {
  switch (view) {
    case "today":
      return `Access ends today (${shortIstDate(now)})`;
    case "tomorrow":
      return `Access ends tomorrow (${shortIstDate(istDayStart(now, 1))})`;
    case "week":
      return `Access ends in the next ${WEEK_DAYS} days`;
    case "due":
      return "Follow-ups due by today";
    case "winback":
      return "Past buyers whose access ended";
    case "lapsed":
      return `Access ended in the last ${LAPSED_LOOKBACK_DAYS} days`;
    case "active":
      return "Shops that can see prices now";
  }
}

/** "₹800" / "₹46k" / "₹1.3 L" — short Indian amounts for lists. */
export function compactRupees(paise: number): string {
  const rupees = Math.round(paise / 100);
  if (rupees >= 100_000) {
    const lakh = rupees / 100_000;
    return `₹${(rupees >= 1_000_000 ? lakh.toFixed(0) : lakh.toFixed(1)).replace(/\.0$/, "")} L`;
  }
  if (rupees >= 1_000) return `₹${Math.round(rupees / 1_000)}k`;
  return `₹${rupees}`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** One line of a copied list. */
export function copyLine(view: AccessView, e: AccessBoardEntry, index: number): string {
  const city = e.city?.trim() ? ` (${e.city.trim()})` : "";
  const parts: string[] = [];
  if (view === "winback") parts.push(`${compactRupees(e.valueTotalPaise)}, ${plural(e.ordersTotal, "order")}`);
  if (e.expiresAt && view !== "today" && view !== "tomorrow") {
    const ended = view === "winback" || view === "lapsed";
    parts.push(`${ended ? "ended" : "ends"} ${shortIstDate(new Date(e.expiresAt))}`);
  } else if (!e.expiresAt && view === "active") {
    parts.push("never expires");
  }
  if (e.cart) parts.push(`cart ${compactRupees(e.cart.valuePaise)}`);
  if (view === "due" && e.lastFollowUp) parts.push(OUTCOME_LABEL[e.lastFollowUp.outcome].toLowerCase());
  return `${index + 1}. ${e.businessName.trim()}${city}${parts.length ? ` — ${parts.join(", ")}` : ""}`;
}

/** The list to paste in the team group: a title, then one numbered line per shop. */
export function copyableList(view: AccessView, entries: readonly AccessBoardEntry[], total: number, now: Date): string {
  const head = `${viewTitle(view, now)} — ${plural(total, "shop")}:`;
  const lines = entries.map((e, i) => copyLine(view, e, i));
  const more = total > entries.length ? [`…and ${total - entries.length} more`] : [];
  return [head, ...lines, ...more].join("\n");
}

/** A cart nobody touched for this long is shown as old. */
export const OLD_CART_DAYS = 30;

/** "Cart ₹1.3 L · 12 products · 2h ago" (or "· old, 12 Oct"). */
export function cartLine(cart: CartSummary, now: Date): string {
  const old = now.getTime() - new Date(cart.updatedAt).getTime() > OLD_CART_DAYS * DAY_MS;
  const when = agoLabel(cart.updatedAt, now);
  return `Cart ${compactRupees(cart.valuePaise)} · ${plural(cart.lines, "product")} · ${old ? `old, ${when}` : when}`;
}

/** "Last order 12 Nov" / "Never ordered". */
export function lastOrderLabel(lastOrderAt: string | null): string {
  return lastOrderAt ? `Last order ${shortIstDate(new Date(lastOrderAt))}` : "Never ordered";
}

/** "just now" / "5m ago" / "2h ago" / "yesterday" / "12 Dec". */
export function agoLabel(atIso: string, now: Date): string {
  const at = new Date(atIso);
  const ms = now.getTime() - at.getTime();
  if (ms < 60_000) return "just now";
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m ago`;
  const days = istDaysUntil(now, at);
  if (days <= 0) return `${Math.floor(ms / 3_600_000)}h ago`;
  if (days === 1) return "yesterday";
  return shortIstDate(at);
}

/** "Call by Raj · 2h ago · No answer · next 20 Dec". */
export function followUpLine(f: FollowUpSummary, now: Date): string {
  const parts = [`${CHANNEL_LABEL[f.channel]} by ${f.adminName}`, agoLabel(f.at, now)];
  if (!isOutgoing(f.channel)) parts.push(OUTCOME_LABEL[f.outcome]);
  if (f.nextAt) {
    const next = new Date(f.nextAt);
    const days = istDaysUntil(next, now);
    parts.push(`next ${days === 0 ? "today" : days === 1 ? "tomorrow" : shortIstDate(next)}`);
  }
  return parts.join(" · ");
}
