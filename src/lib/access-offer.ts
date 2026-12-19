import { AUTO_RENEW_ON_ORDER, CONTACT } from "@/lib/constants";
import { formatPaise } from "@/lib/money";
import { istDayStart, istDaysUntil, plural, shortIstDate, type AccessBoardEntry } from "@/lib/access-board";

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

/** "26 Dec", and on the last two days "26 Dec (kal)" / "26 Dec (aaj)", so
 *  "… {last-day} tak" reads right on any day. */
export function lastDayPhrase(closesAt: Date, now: Date): string {
  const days = istDaysUntil(closesAt, now);
  return `${shortIstDate(closesAt)}${days <= 0 ? " (aaj)" : days === 1 ? " (kal)" : ""}`;
}

/* ------------------------------------------------------------------ */
/* The WhatsApp message                                                */
/* ------------------------------------------------------------------ */

/** Blanks the team can use in the message; filled in for each shop. */
export const MESSAGE_BLANKS = [
  { token: "{name}", label: "Owner's name" },
  { token: "{last-day}", label: "Last day" },
  { token: "{min-order}", label: "Minimum order" },
  { token: "{shop-code}", label: "Shop code" },
  { token: "{cart}", label: "Cart" },
] as const;

export const MESSAGE_MAX = 1000;

/** Live store settings a message may quote, so it is never out of date. */
export interface StoreFacts {
  minOrderPaise: number | null;
  /** Null when no shop code is needed. */
  shopCode: string | null;
}

/**
 * The starting text. In Hinglish on purpose: it goes to customers from the
 * owner, who asked for it that way. (The admin screens themselves are English.)
 * Only shops that really ordered are thanked for ordering.
 */
export function defaultOfferMessage(audience: OfferAudience): string {
  const opening =
    audience === "PAST_BUYERS"
      ? "The Memory Deals se order karne ke liye dhanyavaad. Kaafi samay se aapka order nahi aaya, aur aapka price access band ho gaya tha."
      : "The Memory Deals par aapka price access band ho gaya tha.";
  return [
    "Namaste {name} ji,",
    "",
    `${opening} Humne aapke wholesale prices {last-day} tak phir se khol diye hain.`,
    "",
    `Naye offers aur rates dekhiye, aur kam se kam {min-order} ka order lagaiye. Order karte hi aapko ${AUTO_RENEW_ON_ORDER.EXTEND_DAYS} din ka access aur mil jayega.`,
    "Aapke cart mein {cart} abhi bhi rakhe hain.",
    "",
    "Koi sawaal ya feedback ho to isi message par reply kijiye.",
    "",
    "Shop code: {shop-code}",
    CONTACT.website,
  ].join("\n");
}

/** A problem with the text, in words for the person editing it; null = fine. */
export function messageProblem(text: string): string | null {
  const t = text.trim();
  if (t.length < 10) return "Write the message first.";
  if (t.length > MESSAGE_MAX) return `Keep the message under ${MESSAGE_MAX} characters.`;
  const unknown = (t.match(/\{[^{}\n]*\}/g) ?? []).find((x) => !MESSAGE_BLANKS.some((b) => b.token === x));
  return unknown ? `${unknown} is not a blank we can fill. Use the buttons below the text.` : null;
}

/**
 * The finished message for one shop. A line about something the shop doesn't
 * have (no cart, no shop code in use) is left out rather than sent half empty.
 */
export function fillOfferMessage(
  template: string,
  entry: Pick<AccessBoardEntry, "contactName" | "cart" | "expiresAt">,
  facts: StoreFacts,
  now: Date,
): string {
  const till = entry.expiresAt ? lastDayPhrase(new Date(entry.expiresAt), now) : null;
  const values: Record<string, string | null> = {
    "{name}": entry.contactName.trim(),
    "{last-day}": till,
    "{min-order}": facts.minOrderPaise ? formatPaise(facts.minOrderPaise) : "",
    "{shop-code}": facts.shopCode,
    "{cart}": entry.cart ? plural(entry.cart.lines, "product") : null,
  };
  return template
    .replaceAll("kam se kam {min-order} ka", facts.minOrderPaise ? "kam se kam {min-order} ka" : "apna")
    .split("\n")
    .filter((line) => !Object.entries(values).some(([token, v]) => v === null && line.includes(token)))
    .map((line) => Object.entries(values).reduce((l, [token, v]) => l.replaceAll(token, v ?? ""), line))
    // An empty blank (no name on file) must not leave a double space behind.
    .map((line) => line.replace(/ {2,}/g, " ").replace(/ +([,.])/g, "$1").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
