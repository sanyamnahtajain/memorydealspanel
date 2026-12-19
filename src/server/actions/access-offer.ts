"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { writeAudit } from "@/server/security/audit";
import { limit } from "@/server/security/ratelimit";
import { PERMISSIONS } from "@/lib/permissions";
import { objectIdSchema } from "@/lib/schemas/shared";
import { plural, shortIstDate } from "@/lib/access-board";
import { DAILY_TARGETS, OFFER_AUDIENCES, OFFER_DAYS } from "@/lib/access-offer";
import { endOffer, openNextShops, startOffer, type OfferInfo } from "@/server/services/access-offer";
import { adminAction, type ActionResult } from "./admin-action";

/**
 * Start a price offer, open the day's shops, end it. All three change who can
 * see prices, so they need the same permission as approving access.
 */

function revalidate(): void {
  revalidatePath("/admin", "layout");
  // Price visibility is viewer-gated but cached per path.
  revalidatePath("/", "layout");
}

const audit = (adminId: string, action: string, offer: OfferInfo, what: string) =>
  writeAudit({
    actorType: "admin",
    actorId: adminId,
    action,
    entity: "Customer",
    entityId: offer.id,
    diff: { offer: `${offer.name} · ${what}` },
  });

const openedText = (offer: OfferInfo, opened: number) =>
  `${plural(opened, "shop")} open till ${shortIstDate(new Date(offer.endsAt))}`;

const startSchema = z.object({
  name: z.string().trim().min(3, "Give the offer a name.").max(40, "Keep the name under 40 characters."),
  audience: z.enum(OFFER_AUDIENCES),
  dailyTarget: z.number().int().min(1).max(Math.max(...DAILY_TARGETS)),
  daysEach: z.number().int().min(1).max(Math.max(...OFFER_DAYS)),
});

type Opened = { id: string; opened: number };

export async function startOfferAction(input: z.input<typeof startSchema>): Promise<ActionResult<Opened>> {
  return adminAction<Opened>("access-offer", PERMISSIONS.CUSTOMERS_APPROVE, async (admin) => {
    const rl = await limit(admin.adminId, { points: 10, window: 60 }, "access-offer");
    if (!rl.ok) return { ok: false, error: "Too many tries. Wait a minute." };
    const { offer, opened } = await startOffer(admin, startSchema.parse(input));
    await audit(admin.adminId, "access.offerOpen", offer, openedText(offer, opened));
    revalidate();
    return { ok: true, id: offer.id, opened };
  });
}

export async function openNextShopsAction(input: { id: string }): Promise<ActionResult<Opened>> {
  return adminAction<Opened>("access-offer", PERMISSIONS.CUSTOMERS_APPROVE, async (admin) => {
    const { offer, opened } = await openNextShops(objectIdSchema.parse(input.id));
    await audit(admin.adminId, "access.offerOpen", offer, openedText(offer, opened));
    revalidate();
    return { ok: true, id: offer.id, opened };
  });
}

export async function endOfferAction(input: { id: string }): Promise<ActionResult<{ closed: number }>> {
  return adminAction<{ closed: number }>("access-offer", PERMISSIONS.CUSTOMERS_APPROVE, async (admin) => {
    const { offer, closed } = await endOffer(admin, objectIdSchema.parse(input.id));
    await audit(admin.adminId, "access.offerEnd", offer, `prices closed for ${plural(closed, "shop")}`);
    revalidate();
    return { ok: true, closed };
  });
}
