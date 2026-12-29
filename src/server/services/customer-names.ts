import { prisma } from "@/server/db";
import { shopNamesSchema } from "@/lib/schemas/customer";
import { writeAudit } from "@/server/security/audit";
import { refreshShopSummaries } from "@/server/services/shop-summary";

export type ShopNamesResult =
  | { ok: true; businessName: string; contactName: string }
  | { ok: false; error: string };

/**
 * A shop changes its OWN contact name and shop name (Account › Edit details).
 * The caller passes the signed-in shop's id from the session — never an id
 * from the browser. Applies at once (no admin approval); the mobile number
 * and GST are not editable here. Audited, and the stored shop summaries the
 * admin lists read are refreshed so the new names show everywhere.
 */
export async function updateOwnShopNames(customerId: string, input: unknown): Promise<ShopNamesResult> {
  const parsed = shopNamesSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Please check your details." };
  }
  const before = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { businessName: true, contactName: true },
  });
  if (!before) return { ok: false, error: "Your account was not found. Please sign in again." };

  const { businessName, contactName } = parsed.data;
  if (before.businessName === businessName && before.contactName === contactName) {
    return { ok: true, businessName, contactName };
  }
  await prisma.customer.update({ where: { id: customerId }, data: { businessName, contactName } });
  await writeAudit({
    actorType: "customer",
    actorId: customerId,
    action: "customer.names.update",
    entity: "Customer",
    entityId: customerId,
    diff: { from: before, to: { businessName, contactName } },
  });
  await refreshShopSummaries([customerId]);
  return { ok: true, businessName, contactName };
}
