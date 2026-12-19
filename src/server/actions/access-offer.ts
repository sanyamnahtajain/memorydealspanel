"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { writeAudit } from "@/server/security/audit";
import { limit } from "@/server/security/ratelimit";
import { PERMISSIONS } from "@/lib/permissions";
import { objectIdSchema } from "@/lib/schemas/shared";
import { istDayStart, plural, shortIstDate } from "@/lib/access-board";
import { DAILY_TARGETS, OFFER_AUDIENCES, OFFER_MAX_DAYS, OFFER_MAX_SENDERS, offerEndsAt } from "@/lib/access-offer";
import { endOffer, openOffer } from "@/server/services/access-offer";
import { adminAction, type ActionResult } from "./admin-action";

/**
 * Open / end a price offer. Both change who can see prices, so they need the
 * same permission as approving access (CUSTOMERS_APPROVE).
 */

function revalidate(): void {
  revalidatePath("/admin", "layout");
  // Price visibility is viewer-gated but cached per path.
  revalidatePath("/", "layout");
}

const openSchema = z.object({
  name: z.string().trim().min(3, "Give the offer a name.").max(40, "Keep the name under 40 characters."),
  audience: z.enum(OFFER_AUDIENCES),
  endDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the last day."),
  senderIds: z.array(objectIdSchema).min(1, "Pick who sends the messages.").max(OFFER_MAX_SENDERS),
  dailyTarget: z.number().int().min(1).max(Math.max(...DAILY_TARGETS)),
});

export async function openOfferAction(
  input: z.input<typeof openSchema>,
): Promise<ActionResult<{ id: string; shops: number }>> {
  return adminAction<{ id: string; shops: number }>("access-offer", PERMISSIONS.CUSTOMERS_APPROVE, async (admin) => {
    const rl = await limit(admin.adminId, { points: 10, window: 60 }, "access-offer");
    if (!rl.ok) return { ok: false, error: "Too many tries. Wait a minute." };
    const v = openSchema.parse(input);
    const now = new Date();
    const endsAt = offerEndsAt(v.endDay);
    if (Number.isNaN(endsAt.getTime()) || endsAt.getTime() <= now.getTime()) {
      return { ok: false, error: "The last day can't be in the past." };
    }
    if (endsAt.getTime() >= istDayStart(now, OFFER_MAX_DAYS + 1).getTime()) {
      return { ok: false, error: `Pick a last day within ${OFFER_MAX_DAYS} days.` };
    }
    const offer = await openOffer(admin, { ...v, endsAt }, now);
    await writeAudit({
      actorType: "admin",
      actorId: admin.adminId,
      action: "access.offerOpen",
      entity: "Customer",
      entityId: offer.id,
      diff: { offer: `${offer.name} · ${plural(offer.shopCount, "shop")} · till ${shortIstDate(endsAt)}` },
    });
    revalidate();
    return { ok: true, id: offer.id, shops: offer.shopCount };
  });
}

export async function endOfferAction(input: { id: string }): Promise<ActionResult<{ closed: number }>> {
  return adminAction("access-offer", PERMISSIONS.CUSTOMERS_APPROVE, async (admin) => {
    const id = objectIdSchema.parse(input.id);
    const { offer, closed } = await endOffer(admin, id);
    await writeAudit({
      actorType: "admin",
      actorId: admin.adminId,
      action: "access.offerEnd",
      entity: "Customer",
      entityId: offer.id,
      diff: { offer: `${offer.name} · prices closed for ${plural(closed, "shop")}` },
    });
    revalidate();
    return { ok: true, closed };
  });
}
