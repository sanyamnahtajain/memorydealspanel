"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { PERMISSIONS } from "@/lib/permissions";
import { objectIdSchema } from "@/lib/schemas/shared";
import { FEEDBACK_CHANNELS, feedbackAnswerSchema, feedbackSettingsSchema, type OrderFeedback } from "@/lib/feedback";
import { assertCustomerInScope } from "@/server/auth/gateway-scope";
import { limit } from "@/server/security/ratelimit";
import { writeAudit } from "@/server/security/audit";
import {
  customerOfOrder,
  markFeedbackAsked,
  saveFeedbackAnswer,
  updateFeedbackSettings,
} from "@/server/services/order-feedback";
import { adminAction, type ActionResult } from "./admin-action";

/**
 * Order feedback (admin › Feedback). Anyone who can see customers can work the
 * list; a team member limited to one site only reaches that site's shops.
 * Changing the settings is owner-level.
 */

const askSchema = z.object({
  customerId: objectIdSchema,
  orderIds: z.array(objectIdSchema).min(1).max(50),
  channel: z.enum(FEEDBACK_CHANNELS),
});

export async function markFeedbackAskedAction(
  input: z.input<typeof askSchema>,
): Promise<ActionResult<{ marked: number }>> {
  return adminAction<{ marked: number }>("order-feedback", PERMISSIONS.CUSTOMERS_VIEW, async (admin) => {
    const rl = await limit(admin.adminId, { points: 120, window: 60 }, "feedback-ask");
    if (!rl.ok) return { ok: false, error: "Too many updates at once. Wait a moment." };
    const v = askSchema.parse(input);
    await assertCustomerInScope(admin, v.customerId);
    const marked = await markFeedbackAsked({ adminName: admin.name }, v.customerId, v.orderIds, v.channel);
    await writeAudit({
      actorType: "admin",
      actorId: admin.adminId,
      action: "order.feedback_asked",
      entity: "Customer",
      entityId: v.customerId,
      diff: { orders: v.orderIds.length, channel: v.channel },
    });
    revalidatePath("/admin/feedback");
    revalidatePath("/admin/dashboard");
    return { ok: true, marked };
  });
}

export async function saveFeedbackAnswerAction(
  input: z.input<typeof feedbackAnswerSchema>,
): Promise<ActionResult<{ feedback: OrderFeedback }>> {
  return adminAction<{ feedback: OrderFeedback }>("order-feedback", PERMISSIONS.CUSTOMERS_VIEW, async (admin) => {
    const v = feedbackAnswerSchema.parse(input);
    const customerId = await customerOfOrder(v.orderId);
    if (!customerId) return { ok: false, error: "This order no longer exists." };
    await assertCustomerInScope(admin, customerId);
    const feedback = await saveFeedbackAnswer(v.orderId, { rating: v.rating, note: v.note });
    if (!feedback) return { ok: false, error: "Send the feedback message first." };
    revalidatePath("/admin/feedback");
    return { ok: true, feedback };
  });
}

export async function saveFeedbackSettingsAction(input: unknown): Promise<ActionResult<{ saved: true }>> {
  return adminAction<{ saved: true }>("order-feedback", PERMISSIONS.SETTINGS_MANAGE, async (admin) => {
    if (admin.gatewayIds.length > 0) return { ok: false, error: "Only the owner can change these settings." };
    const parsed = feedbackSettingsSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid settings." };
    const row = await updateFeedbackSettings(parsed.data);
    await writeAudit({
      actorType: "admin",
      actorId: admin.adminId,
      action: "store_settings.feedback",
      entity: "StoreSettings",
      entityId: row.id,
      diff: parsed.data,
    });
    revalidatePath("/admin/feedback");
    revalidatePath("/admin/dashboard");
    return { ok: true, saved: true };
  });
}
