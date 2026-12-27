import type { OrderStatus } from "@prisma/client";

import { AUTO_RENEW_ON_ORDER, CONTACT } from "@/lib/constants";
import { istDaysUntil, plural, shortIstDate, type AccessBoardEntry } from "@/lib/access-board";
import { formatPaise } from "@/lib/money";
import type { OrderTracking } from "@/lib/tracking";

/**
 * WhatsApp message templates — every message the team sends a customer by hand.
 *
 * A USE is a situation ("access ends soon", "order dispatched"). Each has a
 * built-in text and lists the variables that situation can fill. The team can
 * add its own texts per use (Admin → Message templates) and pick the one in
 * use; with none picked, the built-in text is sent. PURE: shared by the editor,
 * the screens that open WhatsApp, and the server.
 *
 * To message customers from a new screen: add a use here, build its values, and
 * call `fillTemplate`. The editor and storage need no change.
 */

/* ------------------------------------------------------------------ */
/* Variables                                                           */
/* ------------------------------------------------------------------ */

/** Button label, and the example shown in previews. */
export const MESSAGE_VARIABLES = {
  name: { label: "Owner's name", example: "Ramesh" },
  shop: { label: "Shop name", example: "Ramesh Mobile" },
  "last-day": { label: "Last day", example: "26 Dec" },
  cart: { label: "Cart", example: "3 products" },
  "min-order": { label: "Minimum order", example: "₹5,000" },
  "shop-code": { label: "Shop code", example: "SHOP-CODE" },
  "order-number": { label: "Order number", example: "MD-1042" },
  courier: { label: "Courier", example: "Delhivery" },
  "tracking-number": { label: "Tracking number", example: "1234567890" },
  "tracking-link": { label: "Tracking link", example: "https://example.com/track" },
  product: { label: "Product", example: "65W Fast Charger" },
  "sent-date": { label: "Sent on", example: "22 Dec" },
  website: { label: "Website", example: CONTACT.website },
} as const;

export type MessageVariable = keyof typeof MESSAGE_VARIABLES;
/** null = this customer or order doesn't have it. */
export type MessageValues = Partial<Record<MessageVariable, string | null>>;

/* ------------------------------------------------------------------ */
/* Uses                                                                */
/* ------------------------------------------------------------------ */

interface MessageUseInfo {
  group: "Shop access" | "Price offer" | "Orders" | "Products";
  label: string;
  /** When the team sends it. */
  when: string;
  variables: readonly MessageVariable[];
  text: string;
}

const DAYS = AUTO_RENEW_ON_ORDER.EXTEND_DAYS;
const SHOP = ["name", "shop", "last-day", "cart", "min-order", "shop-code", "website"] as const;
const ORDER = ["name", "shop", "order-number", "courier", "tracking-number", "tracking-link", "website"] as const;
const TRACKING = ["Sent with {courier}.", "Tracking number: {tracking-number}", "Track: {tracking-link}"];
const SIGNATURE = "— The Memory Deals";

// Offer texts are in Hinglish on purpose: the owner asked for his customers to
// be written to that way. (Admin screens themselves are in English.)
const OFFER_REST = [
  "",
  "Naye offers aur rates dekhiye, aur kam se kam {min-order} ka order lagaiye.",
  `Order karte hi aapko ${DAYS} din ka access aur mil jayega.`,
  "Aapke cart mein {cart} abhi bhi rakhe hain.",
  "",
  "Koi sawaal ya feedback ho to isi message par reply kijiye.",
  "",
  "Shop code: {shop-code}",
  "{website}",
];

const order = (label: string, sentence: string, tracking = true): MessageUseInfo => ({
  group: "Orders",
  label,
  when: `Order page, while the order is “${label.replace("Order ", "")}”`,
  variables: tracking ? ORDER : ORDER.filter((v) => !["courier", "tracking-number", "tracking-link"].includes(v)),
  text: [`Namaste {name}, your order {order-number} ${sentence}`, ...(tracking ? TRACKING : []), SIGNATURE].join("\n"),
});

export const MESSAGE_USES = {
  ACCESS_ENDING: {
    group: "Shop access",
    label: "Access ends soon",
    when: "The shop can still see prices",
    variables: SHOP,
    text: [
      "Hello {name},",
      "Your wholesale price access on The Memory Deals ends on {last-day}.",
      `Place an order before then and your access is extended by ${DAYS} days automatically.`,
      "{website}",
    ].join("\n"),
  },
  ACCESS_ENDED: {
    group: "Shop access",
    label: "Access ended",
    when: "The shop can't see prices any more",
    variables: SHOP,
    text: [
      "Hello {name},",
      "Your wholesale price access on The Memory Deals ended on {last-day}.",
      "Renew it here to see prices and order again: {website}/account/renew",
    ].join("\n"),
  },
  NEW_STOCK: {
    group: "Shop access",
    label: "New stock",
    when: "The shop's access never ends",
    variables: SHOP.filter((v) => v !== "last-day"),
    text: "Hello {name},\nNew stock is live on The Memory Deals. Take a look: {website}",
  },
  OFFER_PAST_BUYER: {
    group: "Price offer",
    label: "Offer, past buyer",
    when: "The shop has ordered before",
    variables: SHOP,
    text: [
      "Namaste {name} ji,",
      "",
      "The Memory Deals se order karne ke liye dhanyavaad. Kaafi samay se aapka order nahi aaya, aur aapka price access band ho gaya tha. Humne aapke wholesale prices {last-day} tak phir se khol diye hain.",
      ...OFFER_REST,
    ].join("\n"),
  },
  OFFER_NEVER_ORDERED: {
    group: "Price offer",
    label: "Offer, never ordered",
    when: "The shop was approved but never ordered",
    variables: SHOP,
    text: [
      "Namaste {name} ji,",
      "",
      "The Memory Deals par aapka price access band ho gaya tha. Humne aapke wholesale prices {last-day} tak phir se khol diye hain.",
      ...OFFER_REST,
    ].join("\n"),
  },
  OFFER_LAST_DAYS: {
    group: "Price offer",
    label: "Offer, last 2 days",
    when: "The shop's prices close today or tomorrow",
    variables: SHOP,
    text: [
      "Namaste {name} ji,",
      "",
      "Aapke wholesale prices {last-day} ko band ho rahe hain. Order karne ka yeh aakhri mauka hai.",
      ...OFFER_REST,
    ].join("\n"),
  },
  ORDER_PLACED: order("Order placed", "has reached us. We will confirm it soon."),
  ORDER_CONFIRMED: order("Order confirmed", "is confirmed. We will pack it soon."),
  ORDER_PROCESSING: order("Order packed", "is packed."),
  ORDER_DISPATCHED: order("Order dispatched", "is dispatched and on the way."),
  ORDER_FULFILLED: order("Order complete", "is complete. Thank you for shopping with us."),
  ORDER_CANCELLED: order("Order cancelled", "was cancelled. Please call us if you have any question.", false),
  ORDER_FEEDBACK: {
    group: "Orders",
    label: "Feedback after delivery",
    when: "Feedback list, a few days after the order went out",
    variables: ["name", "shop", "order-number", "sent-date", "website"],
    text: [
      "Namaste {name}, thank you for ordering from The Memory Deals.",
      "Your order {order-number} was sent on {sent-date}. How were the products and the delivery?",
      "Please rate us from 1 to 5 and share any feedback by replying here.",
      SIGNATURE,
    ].join("\n"),
  },
  PRODUCT_UPDATE: {
    group: "Products",
    label: "Product update",
    when: "Product page, to shops that bought it",
    variables: ["name", "shop", "product", "website"],
    text: [
      "Namaste {name}, The Memory Deals here.",
      "You ordered {product} from us earlier, and we have an update on it. Reply here and we'll share the details.",
      SIGNATURE,
    ].join("\n"),
  },
} as const satisfies Record<string, MessageUseInfo>;

export type MessageUse = keyof typeof MESSAGE_USES;
export const MESSAGE_USE_KEYS = Object.keys(MESSAGE_USES) as [MessageUse, ...MessageUse[]];
export const messageUse = (use: MessageUse): MessageUseInfo => MESSAGE_USES[use];

export const isMessageUse = (v: string | null | undefined): v is MessageUse => Boolean(v && v in MESSAGE_USES);

/* ------------------------------------------------------------------ */
/* Writing and filling                                                 */
/* ------------------------------------------------------------------ */

export const MESSAGE_MAX = 1000;
export const TEMPLATE_NAME_MAX = 40;
/** Own texts per use: plenty to choose from, short enough to read through. */
export const TEMPLATES_PER_USE = 20;

const BLANK = /\{([^{}\n]*)\}/g;

/** A problem with the text, in words for the person editing it; null = fine. */
export function messageProblem(text: string, use: MessageUse): string | null {
  const t = text.trim();
  if (t.length < 10) return "Write the message first.";
  if (t.length > MESSAGE_MAX) return `Keep the message under ${MESSAGE_MAX} characters.`;
  const allowed: readonly string[] = messageUse(use).variables;
  const bad = [...t.matchAll(BLANK)].find((m) => !allowed.includes(m[1]));
  if (!bad) return null;
  return bad[1] in MESSAGE_VARIABLES
    ? `${bad[0]} can't be filled in for this message.`
    : `${bad[0]} is not a variable. Use the buttons below the text.`;
}

/**
 * The finished message. A line that needs something this customer doesn't have
 * (no cart, no tracking yet) is left out, never sent half empty.
 */
export function fillTemplate(text: string, values: MessageValues): string {
  return text
    .split("\n")
    .filter((line) => [...line.matchAll(BLANK)].every((m) => values[m[1] as MessageVariable] != null))
    .map((line) =>
      line
        .replace(BLANK, (_, v: MessageVariable) => values[v] ?? "")
        // An empty name must not leave a double space or " ," behind.
        .replace(/ {2,}/g, " ")
        .replace(/ +([,.])/g, "$1")
        .trimEnd(),
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/* ------------------------------------------------------------------ */
/* The kit a screen needs to write messages                            */
/* ------------------------------------------------------------------ */

/** Live store settings a message may quote, so it is never out of date. */
export interface StoreFacts {
  minOrderPaise: number | null;
  /** Null when no shop code is needed. */
  shopCode: string | null;
}

export interface MessageKit {
  /** The text in use for each situation. */
  texts: Record<MessageUse, string>;
  facts: StoreFacts;
}

const factValues = (f: StoreFacts): MessageValues => ({
  "min-order": f.minOrderPaise ? formatPaise(f.minOrderPaise) : null,
  "shop-code": f.shopCode,
  website: CONTACT.website,
});

/** Example values for the editor's preview, with the real store settings. */
export function previewValues(facts: StoreFacts): MessageValues {
  const examples = Object.fromEntries(Object.entries(MESSAGE_VARIABLES).map(([k, v]) => [k, v.example]));
  return { ...examples, ...factValues(facts) };
}

type MessageShop = Pick<AccessBoardEntry, "businessName" | "contactName" | "cart" | "expiresAt" | "ordersTotal"> & {
  /** The shop's own site address when it is not the main site (e.g. Faridabad). */
  site?: string | null;
};

function shopMessage(kit: MessageKit, use: MessageUse, e: MessageShop): string {
  return fillTemplate(kit.texts[use], {
    ...factValues(kit.facts),
    // A gateway shop's reminder links to its own site, not the main one.
    ...(e.site ? { website: e.site } : {}),
    name: e.contactName.trim(),
    shop: e.businessName.trim(),
    "last-day": e.expiresAt ? shortIstDate(new Date(e.expiresAt)) : null,
    cart: e.cart ? plural(e.cart.lines, "product") : null,
  });
}

/** Shop access: the reminder that fits where this shop's access stands. */
export function accessMessage(kit: MessageKit, e: MessageShop, now: Date): string {
  const use = !e.expiresAt ? "NEW_STOCK" : new Date(e.expiresAt) <= now ? "ACCESS_ENDED" : "ACCESS_ENDING";
  return shopMessage(kit, use, e);
}

/** Price offer: thanks past buyers, and turns urgent on a shop's last 2 days. */
export function offerMessage(kit: MessageKit, e: MessageShop, now: Date): string {
  const last = e.expiresAt !== null && istDaysUntil(new Date(e.expiresAt), now) <= 1;
  return shopMessage(kit, last ? "OFFER_LAST_DAYS" : e.ordersTotal > 0 ? "OFFER_PAST_BUYER" : "OFFER_NEVER_ORDERED", e);
}

const ORDER_USE: Record<OrderStatus, MessageUse> = {
  PLACED: "ORDER_PLACED",
  CONFIRMED: "ORDER_CONFIRMED",
  PROCESSING: "ORDER_PROCESSING",
  DISPATCHED: "ORDER_DISPATCHED",
  FULFILLED: "ORDER_FULFILLED",
  CANCELLED: "ORDER_CANCELLED",
};

export function orderMessage(
  kit: MessageKit,
  o: { status: OrderStatus; orderNumber: string; contactName: string; businessName: string; tracking: OrderTracking | null },
): string {
  return fillTemplate(kit.texts[ORDER_USE[o.status]], {
    ...factValues(kit.facts),
    name: o.contactName.trim() || o.businessName.trim(),
    shop: o.businessName.trim(),
    "order-number": o.orderNumber,
    courier: o.tracking?.courierName || null,
    "tracking-number": o.tracking?.trackingId || null,
    "tracking-link": o.tracking?.url || null,
  });
}

export function productMessage(
  kit: MessageKit,
  p: { contactName: string; businessName: string; product: string },
): string {
  return fillTemplate(kit.texts.PRODUCT_UPDATE, {
    ...factValues(kit.facts),
    name: p.contactName.trim() || p.businessName.trim(),
    shop: p.businessName.trim(),
    product: p.product,
  });
}

/**
 * Feedback list: one message per shop, naming its order(s) and the day they
 * went out. Several orders read "MD-1, MD-2" with the latest send date.
 */
export function feedbackMessage(
  kit: MessageKit,
  f: { contactName: string; businessName: string; orderNumbers: string[]; sentAt: Date; site?: string | null },
): string {
  return fillTemplate(kit.texts.ORDER_FEEDBACK, {
    ...factValues(kit.facts),
    ...(f.site ? { website: f.site } : {}),
    name: f.contactName.trim() || f.businessName.trim(),
    shop: f.businessName.trim(),
    "order-number": f.orderNumbers.join(", "),
    "sent-date": shortIstDate(f.sentAt),
  });
}
