/**
 * "Your history with the shop" — what a signed-in customer is shown about
 * their own orders and price requests (owner request), and the plain notes
 * that explain why prices stopped or may not open again.
 *
 * It is the customer-facing face of the admin approval review
 * (lib/access-review): the same counts, so what the shop decides on and what
 * the customer is told can never disagree.
 *
 * SIMPLE ENGLISH ONLY (shop rule, see lib/access-status): short sentences,
 * everyday words, say what to do next.
 *
 * Money: `spentLabel` is pre-formatted on the server and present ONLY for a
 * viewer who can see prices right now (the "no amounts without price access"
 * rule). Counts and dates are always fine.
 *
 * Pure: no server imports.
 */

/** After this many days with no order, the customer is told plainly. */
export const CUSTOMER_QUIET_DAYS = 60;

/** Approvals with no order after them before the customer is warned. */
export const CUSTOMER_WARN_UNUSED = 2;

export interface MyHistory {
  ordersTotal: number;
  lastOrderAt: string | null;
  /** Price requests sent, all time (first ask + every renewal). */
  requestsTotal: number;
  approvalsTotal: number;
  approvalsSinceLastOrder: number;
  /** "₹1,24,500" — only when the viewer can see prices right now. */
  spentLabel: string | null;
  /** Live price access right now. */
  priceAccess: boolean;
  /** The shop removed access (not re-approved since): when + why. */
  removedAt?: string | null;
  removedReason?: string | null;
}

export type NoteTone = "success" | "info" | "warning" | "danger";

export interface MyHistoryNote {
  tone: NoteTone;
  title: string;
  body: string;
}

const DAY = 86_400_000;

export function daysSince(iso: string, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / DAY));
}

/**
 * At most ONE note — the most useful thing to say. Order of importance:
 * repeated approvals with no order → no order in 60 days → thanks for
 * ordering → first-time welcome.
 */
export function myHistoryNote(h: MyHistory, now: Date = new Date()): MyHistoryNote | null {
  // Removed by the shop (e.g. payment pending): say so first, and plainly.
  if (h.removedAt && !h.priceAccess) {
    return {
      tone: "danger",
      title: "Your prices are paused.",
      body: h.removedReason
        ? `Reason: ${h.removedReason}. Please talk to the shop to open them again.`
        : "Please talk to the shop to open them again.",
    };
  }

  const quiet =
    h.lastOrderAt === null ? h.approvalsTotal > 0 : daysSince(h.lastOrderAt, now) > CUSTOMER_QUIET_DAYS;

  if (h.approvalsSinceLastOrder >= CUSTOMER_WARN_UNUSED) {
    return {
      tone: "danger",
      title:
        h.ordersTotal === 0
          ? `You got prices ${h.approvalsSinceLastOrder} times, but did not order.`
          : `You got prices ${h.approvalsSinceLastOrder} times since your last order, but did not order.`,
      body: "The shop may not open prices again without an order. Please call or WhatsApp the shop before you ask.",
    };
  }

  if (quiet) {
    return {
      tone: "warning",
      title: `You have not ordered in the last ${CUSTOMER_QUIET_DAYS} days.`,
      body: h.priceAccess
        ? "Prices stay open for shops that order. Place an order to keep your prices open."
        : "Prices stay open for shops that order. When the shop opens your prices again, please place an order soon.",
    };
  }

  if (h.lastOrderAt) {
    const d = daysSince(h.lastOrderAt, now);
    return {
      tone: "success",
      title: "Thank you for ordering!",
      body: `Your last order was ${d === 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`}. Every order keeps your prices open for 30 more days.`,
    };
  }

  if (h.approvalsTotal === 0) {
    return {
      tone: "info",
      title: "New shop — welcome!",
      body: "We check new shops within one business day. After prices open, your first order keeps them open.",
    };
  }

  return null;
}
