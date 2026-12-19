import { AUTO_RENEW_ON_ORDER, CONTACT } from "@/lib/constants";
import { istDayStart, plural, shortIstDate, type AccessBoardEntry } from "@/lib/access-board";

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

export const OFFER_TABS = ["today", "waiting", "messaged", "ordered"] as const;
export type OfferTab = (typeof OFFER_TABS)[number];

export const OFFER_TAB_LABEL: Record<OfferTab, string> = {
  today: "Today",
  waiting: "All waiting",
  messaged: "Contacted",
  ordered: "Ordered",
};

export function parseOfferTab(raw: string | undefined | null): OfferTab {
  return (OFFER_TABS as readonly string[]).includes(raw ?? "") ? (raw as OfferTab) : "today";
}

export const OFFER_MAX_DAYS = 30;
export const OFFER_DEFAULT_DAYS = 7;
/** Most shops one offer opens, biggest past business first. 30 messages a day
 *  for 30 days reaches 900, so a larger group could never be followed up. */
export const OFFER_MAX_SHOPS = 1000;
/** Shops to message per day. Kept low: bulk sends get a WhatsApp number blocked. */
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

/** The WhatsApp message for one shop in a running offer. */
export function offerMessage(
  offer: { name: string; endsAt: string },
  entry: Pick<AccessBoardEntry, "contactName" | "cart">,
): string {
  const name = entry.contactName.trim() || "there";
  return [
    `Hello ${name},`,
    `${offer.name}: your wholesale prices on The Memory Deals are open again till ${shortIstDate(new Date(offer.endsAt))}.`,
    ...(entry.cart ? [`You still have ${plural(entry.cart.lines, "product")} waiting in your cart.`] : []),
    `Place one order before then and your prices stay open for ${AUTO_RENEW_ON_ORDER.EXTEND_DAYS} more days.`,
    CONTACT.website,
  ].join("\n");
}
