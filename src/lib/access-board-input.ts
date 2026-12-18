import { z } from "zod";

import { objectIdSchema } from "@/lib/schemas/shared";
import { CALL_OUTCOMES, istDayStart } from "@/lib/access-board";

/**
 * Input rules for logging a follow-up (Admin → Shop access). Pure, so the
 * same rules are unit-tested and enforced by the server action.
 */

export const MAX_NEXT_DAYS = 90;

export class FollowUpInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FollowUpInputError";
  }
}

export const followUpSchema = z
  .object({
    customerId: objectIdSchema,
    channel: z.enum(["WHATSAPP", "CALL", "NOTE"]),
    outcome: z.enum(["MESSAGED", "NO_ANSWER", "WILL_ORDER", "CALL_BACK", "NOT_INTERESTED", "OTHER"]),
    note: z.string().trim().max(500, "Keep the note under 500 characters.").optional().nullable(),
    /** IST calendar date "YYYY-MM-DD" of the next contact. */
    nextDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a valid date.")
      .optional()
      .nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.channel === "WHATSAPP" && v.outcome !== "MESSAGED") {
      ctx.addIssue({ code: "custom", path: ["outcome"], message: "Invalid outcome for a WhatsApp reminder." });
    }
    if (v.channel === "CALL" && !CALL_OUTCOMES.includes(v.outcome)) {
      ctx.addIssue({ code: "custom", path: ["outcome"], message: "Pick what happened on the call." });
    }
    if (v.channel === "NOTE" && v.outcome !== "OTHER") {
      ctx.addIssue({ code: "custom", path: ["outcome"], message: "Invalid outcome for a note." });
    }
    if (v.channel === "NOTE" && !v.note?.trim()) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "Write the note first." });
    }
    if (v.outcome === "CALL_BACK" && !v.nextDate) {
      ctx.addIssue({ code: "custom", path: ["nextDate"], message: "Pick when to call back." });
    }
  });

export type FollowUpInput = z.infer<typeof followUpSchema>;

/**
 * "YYYY-MM-DD" (an IST calendar day) → 10:00 IST that day. Must fall between
 * today and MAX_NEXT_DAYS ahead.
 */
export function parseNextDate(value: string, now: Date): Date {
  const [y, m, d] = value.split("-").map(Number);
  // 10:00 IST = 04:30 UTC — a working-hours time inside that IST day.
  const at = new Date(Date.UTC(y, m - 1, d, 4, 30));
  if (Number.isNaN(at.getTime()) || at.getUTCDate() !== d) throw new FollowUpInputError("Pick a valid date.");
  if (at.getTime() < istDayStart(now).getTime()) throw new FollowUpInputError("The next contact can't be in the past.");
  if (at.getTime() >= istDayStart(now, MAX_NEXT_DAYS + 1).getTime()) {
    throw new FollowUpInputError(`Pick a date within ${MAX_NEXT_DAYS} days.`);
  }
  return at;
}
