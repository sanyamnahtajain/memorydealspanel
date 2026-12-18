import { AUTO_RENEW_ON_ORDER, CONTACT } from "@/lib/constants";
import { istDaysUntil } from "@/lib/notify/expiry-milestones";

/**
 * Access board — "whose price access ends when?", the owner's daily list
 * (Raghav, Dec 2026: "roz ek list chahiye jinka access kal khatam ho raha
 * hai, aur kitne log website pe active hain — naam ke saath").
 *
 * Pure: buckets by IST CALENDAR day (same rule as the expiry nudges, so
 * "kal" here is the "kal" the buyer was told), and writes the two texts the
 * team needs — a ready WhatsApp message per shop, and a copyable list for
 * the team group.
 */

export const ACCESS_VIEWS = ["tomorrow", "today", "week", "lapsed", "winback", "active"] as const;
export type AccessView = (typeof ACCESS_VIEWS)[number];

/** How far back a lapse still counts as "just lapsed" (win-back list). */
export const LAPSED_LOOKBACK_DAYS = 7;
/** "This week" = ending 2..WEEK_DAYS IST days from today. */
export const WEEK_DAYS = 7;

export interface AccessBoardEntry {
  customerId: string;
  businessName: string;
  contactName: string;
  city: string | null;
  phone: string;
  /** ISO; null = never expires. */
  expiresAt: string | null;
  /** ISO of the last non-cancelled order, or null (never ordered). */
  lastOrderAt: string | null;
  /** Non-cancelled orders in the last 30 days. */
  orders30: number;
  /** All-time non-cancelled orders and their payable value (win-back list). */
  ordersTotal?: number;
  valueTotalPaise?: number;
}

/**
 * Which list a shop belongs to today. A shop can be in "tomorrow" AND in
 * "active" — `active` is everyone who can see prices right now; the other
 * views are the time slices the team acts on.
 */
export function accessSlice(expiresAt: Date | null, now: Date): Exclude<AccessView, "active" | "winback"> | null {
  if (!expiresAt) return null;
  const days = istDaysUntil(expiresAt, now);
  if (expiresAt.getTime() <= now.getTime()) return days >= -LAPSED_LOOKBACK_DAYS ? "lapsed" : null;
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  if (days <= WEEK_DAYS) return "week";
  return null;
}

const DATE_FMT = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/** "19 Dec" in IST. */
export function shortIstDate(at: Date): string {
  return DATE_FMT.format(at);
}

/** "kal (19 Dec)" / "aaj" / "22 Dec ko" — when the access ends, in Hinglish. */
export function whenItEnds(expiresAt: Date, now: Date): string {
  const days = istDaysUntil(expiresAt, now);
  if (days <= 0) return "aaj";
  if (days === 1) return `kal (${shortIstDate(expiresAt)})`;
  return `${shortIstDate(expiresAt)} ko`;
}

/**
 * The WhatsApp message for one shop. Ending soon: "order now and your access
 * grows by 30 days" (the real auto-renew rule). Lapsed: the renew link.
 */
export function reminderMessage(entry: Pick<AccessBoardEntry, "contactName" | "expiresAt">, now: Date): string {
  const name = entry.contactName.trim() || "Sir";
  const site = CONTACT.website;
  if (!entry.expiresAt) {
    return [`Namaste ${name} ji 🙏`, `The Memory Deals par naye products aa gaye hain — dekh lijiye: ${site}`].join("\n");
  }
  const at = new Date(entry.expiresAt);
  if (at.getTime() <= now.getTime()) {
    return [
      `Namaste ${name} ji 🙏`,
      `The Memory Deals par aapka price access ${shortIstDate(at)} ko khatam ho gaya.`,
      `Dobara wholesale price dekhne ke liye yahan se renew kar lijiye: ${site}/account/renew`,
    ].join("\n");
  }
  return [
    `Namaste ${name} ji 🙏`,
    `The Memory Deals par aapka price access ${whenItEnds(at, now)} khatam ho raha hai.`,
    `Usse pehle ek order kar dijiye — order karte hi access ${AUTO_RENEW_ON_ORDER.EXTEND_DAYS} din aur badh jaata hai.`,
    site,
  ].join("\n");
}

const VIEW_TITLE: Record<AccessView, (now: Date) => string> = {
  today: () => "Aaj access khatam",
  tomorrow: (now) => `Kal (${shortIstDate(new Date(now.getTime() + 86_400_000))}) access khatam`,
  week: () => `Agle ${WEEK_DAYS} din mein access khatam`,
  lapsed: () => `Pichhle ${LAPSED_LOOKBACK_DAYS} din mein access khatam, renew nahi hua`,
  winback: () => "Pehle order kiya, ab access khatam — wapas laao",
  active: () => "Website pe price dekh rahe (access live)",
};

export function viewTitle(view: AccessView, now: Date): string {
  return VIEW_TITLE[view](now);
}

/** The list to paste in the team group: a title, then one numbered line per shop. */
export function copyableList(view: AccessView, entries: readonly AccessBoardEntry[], now: Date): string {
  const lines = entries.map((e, i) => {
    const city = e.city?.trim() ? ` (${e.city.trim()})` : "";
    if (view === "winback") {
      const ended = e.expiresAt ? `, khatam ${shortIstDate(new Date(e.expiresAt))}` : "";
      return `${i + 1}. ${e.businessName.trim()}${city} — ${compactRupees(e.valueTotalPaise ?? 0)}, ${e.ordersTotal ?? 0} ${(e.ordersTotal ?? 0) === 1 ? "order" : "orders"}${ended}`;
    }
    const when =
      view === "week" || view === "active" || view === "lapsed"
        ? e.expiresAt
          ? ` — ${shortIstDate(new Date(e.expiresAt))}`
          : " — kabhi khatam nahi"
        : "";
    return `${i + 1}. ${e.businessName.trim()}${city}${when}`;
  });
  return [`${viewTitle(view, now)} — ${entries.length} dukaan:`, ...lines].join("\n");
}

/** "₹1.2 L" / "₹45k" / "₹800" — short Indian amounts for lists. */
export function compactRupees(paise: number): string {
  const rupees = Math.round(paise / 100);
  if (rupees >= 100_000) return `₹${(rupees / 100_000).toFixed(rupees >= 1_000_000 ? 0 : 1).replace(/\.0$/, "")} L`;
  if (rupees >= 1_000) return `₹${Math.round(rupees / 1_000)}k`;
  return `₹${rupees}`;
}

/** "Last order 12 Nov" / "Never ordered". */
export function lastOrderLabel(lastOrderAt: string | null): string {
  return lastOrderAt ? `Last order ${shortIstDate(new Date(lastOrderAt))}` : "Never ordered";
}

