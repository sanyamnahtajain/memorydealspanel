import { istDayStart } from "@/lib/access-board";

/**
 * Price offers — each day prices open for the next few shops of a chosen
 * group, and every shop gets its own few days ("Christmas offer"). PURE: audiences, limits, dates and texts, shared by the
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

export const OFFER_TABS = ["today", "earlier", "ordered", "waiting", "feedback"] as const;
export type OfferTab = (typeof OFFER_TABS)[number];

export const OFFER_TAB_LABEL: Record<OfferTab, string> = {
  today: "Today",
  waiting: "Not opened",
  earlier: "Earlier days",
  ordered: "Ordered",
  feedback: "What shops say",
};

export function parseOfferTab(raw: string | undefined | null): OfferTab {
  return (OFFER_TABS as readonly string[]).includes(raw ?? "") ? (raw as OfferTab) : "today";
}

/** How long each shop can see prices once it is opened. */
export const OFFER_DAYS = [3, 5, 7, 10, 15] as const;
export const DEFAULT_OFFER_DAYS = 7;
/** Shops opened per day. Kept low: each one gets a message and a call, and
 *  bulk sends get a WhatsApp number blocked. */
export const DAILY_TARGETS = [10, 15, 20, 25, 30] as const;
export const DEFAULT_DAILY_TARGET = 25;

/** `grantedBy` of every grant an offer opens. The "system:" prefix keeps these
 *  grants out of the approval review (nobody vouched for the shop by hand). */
export function offerGrantTag(offerId: string): string {
  return `system:offer:${offerId}`;
}

/** Opened on the 19th for 7 days → the last moment of the 26th, India time. */
export function offerClosesAt(openedAt: Date, days: number): Date {
  return new Date(istDayStart(openedAt, days + 1).getTime() - 1);
}

/** If a batch is opened every day from `now`: how many days that takes, when
 *  the last batch opens and when it closes. */
export function offerPlan(shops: number, perDay: number, days: number, now: Date) {
  const batches = Math.max(1, Math.ceil(shops / Math.max(1, perDay)));
  const lastOpens = istDayStart(now, batches - 1);
  return { batches, firstCloses: offerClosesAt(now, days), lastOpens, lastCloses: offerClosesAt(lastOpens, days) };
}

/** The touches every shop should get, in order. */
export const OFFER_STEPS = ["WHATSAPP", "CALL", "GROUP"] as const;
export type OfferStep = (typeof OFFER_STEPS)[number];
export const OFFER_STEP_LABEL: Record<OfferStep, string> = { WHATSAPP: "Message", CALL: "Call", GROUP: "Group" };

/** The team's goal: this share of opened shops places an order. */
export const OFFER_GOAL_PERCENT = 50;

export const percent = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 100) : 0);
