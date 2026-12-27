import { z } from "zod";

/**
 * Order feedback (owner request, 27 Dec 2026).
 *
 * A few days after an order goes out, the shop shows up in "Feedback due"
 * (admin › Feedback, and a tile on the Dashboard). The team sends a WhatsApp
 * message asking how it went, the shop drops off the list, and whatever the
 * shop says (a 1–5 rating and a note) is saved on the order.
 *
 * "Went out" = the moment the order was marked Dispatched, or — because the
 * team usually moves orders straight from Placed to Fulfilled — Fulfilled.
 * Orders from before either stamp existed fall back to the placed date.
 *
 * Everything that may change (how many days, how far back) is an admin
 * setting, not code. Pure module: shared by the service, actions and UI.
 */

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export interface FeedbackSettings {
  /** Show the list and the Dashboard tile at all. */
  enabled: boolean;
  /** Days after the order went out before the shop is due. */
  daysAfterDispatch: number;
  /** Only orders that went out within this many days (keeps the list fresh). */
  lookbackDays: number;
}

export const DEFAULT_FEEDBACK_SETTINGS: FeedbackSettings = {
  enabled: true,
  daysAfterDispatch: 5,
  lookbackDays: 14,
};

export const feedbackSettingsSchema = z
  .object({
    enabled: z.boolean(),
    daysAfterDispatch: z.number().int().min(0, "Use 0 or more days").max(60, "At most 60 days"),
    lookbackDays: z.number().int().min(1).max(120, "At most 120 days"),
  })
  .refine((s) => s.lookbackDays > s.daysAfterDispatch, {
    path: ["lookbackDays"],
    message: "Look back further than the waiting days",
  });

export function parseFeedbackSettings(raw: unknown): FeedbackSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_FEEDBACK_SETTINGS };
  const parsed = feedbackSettingsSchema.safeParse({ ...DEFAULT_FEEDBACK_SETTINGS, ...(raw as object) });
  return parsed.success ? parsed.data : { ...DEFAULT_FEEDBACK_SETTINGS };
}

/* ------------------------------------------------------------------ */
/* Per-order feedback record                                           */
/* ------------------------------------------------------------------ */

export const FEEDBACK_CHANNELS = ["WHATSAPP", "CALL"] as const;
export type FeedbackChannel = (typeof FEEDBACK_CHANNELS)[number];
export const FEEDBACK_NOTE_MAX = 500;

export interface OrderFeedback {
  askedAt: string;
  askedByName: string;
  channel: FeedbackChannel;
  /** 1–5, once the shop answers. */
  rating: number | null;
  note: string | null;
  answeredAt: string | null;
}

const storedFeedback = z.object({
  askedAt: z.string(),
  askedByName: z.string().catch(""),
  channel: z.enum(FEEDBACK_CHANNELS).catch("WHATSAPP"),
  rating: z.number().int().min(1).max(5).nullable().catch(null),
  note: z.string().nullable().catch(null),
  answeredAt: z.string().nullable().catch(null),
});

export function parseOrderFeedback(raw: unknown): OrderFeedback | null {
  const p = storedFeedback.safeParse(raw);
  return p.success ? p.data : null;
}

export const feedbackAnswerSchema = z.object({
  orderId: z.string().regex(/^[a-f\d]{24}$/i),
  rating: z.number().int().min(1).max(5).nullable(),
  note: z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().max(FEEDBACK_NOTE_MAX))
    .nullable(),
});

/* ------------------------------------------------------------------ */
/* When is an order due?                                               */
/* ------------------------------------------------------------------ */

const DAY = 86_400_000;

export interface FeedbackOrderDates {
  placedAt: Date;
  dispatchedAt: Date | null;
  fulfilledAt: Date | null;
}

/** The day the order went out (see the module note). */
export function wentOutAt(o: FeedbackOrderDates): Date {
  return o.dispatchedAt ?? o.fulfilledAt ?? o.placedAt;
}

/**
 * The window of "went out" dates that are due right now:
 * older than `daysAfterDispatch`, newer than `lookbackDays`.
 */
export function dueWindow(settings: FeedbackSettings, now: Date): { from: Date; to: Date } {
  return {
    from: new Date(now.getTime() - settings.lookbackDays * DAY),
    to: new Date(now.getTime() - settings.daysAfterDispatch * DAY),
  };
}

export function isFeedbackDue(o: FeedbackOrderDates, settings: FeedbackSettings, now: Date): boolean {
  const t = wentOutAt(o).getTime();
  const { from, to } = dueWindow(settings, now);
  return t <= to.getTime() && t >= from.getTime();
}

/** "3 days ago" style label used on the list. */
export function daysAgoLabel(d: Date, now: Date): string {
  const days = Math.max(0, Math.floor((now.getTime() - d.getTime()) / DAY));
  return days === 0 ? "today" : days === 1 ? "1 day ago" : `${days} days ago`;
}
