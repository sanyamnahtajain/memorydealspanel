import { AUTO_RENEW_ON_ORDER, CONTACT } from "@/lib/constants";
import { istDayStart, istDaysUntil, plural, shortIstDate, type AccessBoardEntry } from "@/lib/access-board";

/**
 * Price offers — prices open for a chosen group of shops until a set day
 * ("Christmas offer"). PURE: audiences, limits, dates and texts, shared by the
 * server and the offer page.
 */

export const OFFER_AUDIENCES = ["PAST_BUYERS", "NEVER_ORDERED", "EVERYONE"] as const;
export type OfferAudience = (typeof OFFER_AUDIENCES)[number];

export const AUDIENCE_LABEL: Record<OfferAudience, string> = {
  PAST_BUYERS: "Past buyers",
  NEVER_ORDERED: "Never ordered",
  EVERYONE: "Everyone",
};

export const AUDIENCE_HINT: Record<OfferAudience, string> = {
  PAST_BUYERS: "Ordered before, prices now closed",
  NEVER_ORDERED: "Approved before, never ordered, prices now closed",
  EVERYONE: "Both groups, past buyers first",
};

export const OFFER_TABS = ["today", "waiting", "contacted", "ordered", "feedback"] as const;
export type OfferTab = (typeof OFFER_TABS)[number];

export const OFFER_TAB_LABEL: Record<OfferTab, string> = {
  today: "Today",
  waiting: "Not started",
  contacted: "Earlier days",
  ordered: "Ordered",
  feedback: "What shops say",
};

export function parseOfferTab(raw: string | undefined | null): OfferTab {
  return (OFFER_TABS as readonly string[]).includes(raw ?? "") ? (raw as OfferTab) : "today";
}

export const OFFER_MAX_DAYS = 30;
export const OFFER_DEFAULT_DAYS = 7;
/** Most shops one offer opens, biggest past business first. More than a small
 *  team can message by hand before any offer ends. */
export const OFFER_MAX_SHOPS = 1000;
/** New shops the team takes up per day. Kept low: bulk sends get a WhatsApp number blocked. */
export const DAILY_TARGETS = [10, 15, 20, 25, 30] as const;
export const DEFAULT_DAILY_TARGET = 25;

/** `grantedBy` of every grant an offer opens. The "system:" prefix keeps these
 *  grants out of the approval review (nobody vouched for the shop by hand). */
export function offerGrantTag(offerId: string): string {
  return `system:offer:${offerId}`;
}

/** Last moment of the IST day "YYYY-MM-DD", so "open till 26 Dec" includes the 26th. */
export function offerEndsAt(dayKey: string): Date {
  const [y, m, d] = dayKey.split("-").map(Number);
  const noonIst = new Date(Date.UTC(y, m - 1, d, 6, 30));
  return new Date(istDayStart(noonIst, 1).getTime() - 1);
}

/** Days needed to message everyone at the daily pace. */
export function daysToMessage(shops: number, perDay: number): number {
  return shops <= 0 ? 0 : Math.ceil(shops / Math.max(1, perDay));
}

/** The touches every shop should get, in order. */
export const OFFER_STEPS = ["WHATSAPP", "CALL", "GROUP"] as const;
export type OfferStep = (typeof OFFER_STEPS)[number];
export const OFFER_STEP_LABEL: Record<OfferStep, string> = { WHATSAPP: "Message", CALL: "Call", GROUP: "Group" };

/** The team's goal: this share of contacted shops places an order. */
export const OFFER_GOAL_PERCENT = 50;

export const percent = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** "till 26 Dec", or a nudge once the end is close: "only till tomorrow (26 Dec)". */
export function offerTill(endsAt: Date, now: Date): string {
  const days = istDaysUntil(endsAt, now);
  if (days <= 0) return "only till tonight";
  if (days === 1) return `only till tomorrow (${shortIstDate(endsAt)})`;
  return `till ${shortIstDate(endsAt)}`;
}

type OfferText = { name: string; endsAt: string };

const RENEWS = `Place one order before then and your prices stay open for ${AUTO_RENEW_ON_ORDER.EXTEND_DAYS} more days.`;

/** The WhatsApp message for one shop in a running offer. */
export function offerMessage(
  offer: OfferText,
  entry: Pick<AccessBoardEntry, "contactName" | "cart">,
  now: Date,
): string {
  const name = entry.contactName.trim() || "there";
  return [
    `Hello ${name},`,
    `${offer.name}: your wholesale prices on The Memory Deals are open again ${offerTill(new Date(offer.endsAt), now)}.`,
    ...(entry.cart ? [`You still have ${plural(entry.cart.lines, "product")} waiting in your cart.`] : []),
    RENEWS,
    CONTACT.website,
  ].join("\n");
}

/** The text to post in customer groups, e.g. under a video. It must not say
 *  that everyone's prices are open: a group also has shops outside the offer. */
export function offerGroupMessage(offer: OfferText, now: Date): string {
  return [
    `${offer.name} from The Memory Deals`,
    `We have opened wholesale prices again for many of our past buyers, ${offerTill(new Date(offer.endsAt), now)}.`,
    "Sign in with your registered number to check yours.",
    RENEWS,
    CONTACT.website,
  ].join("\n");
}
