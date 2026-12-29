"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { adminAction, type ActionResult } from "@/server/actions/admin-action";
import { PERMISSIONS } from "@/lib/permissions";
import { writeAudit } from "@/server/security/audit";
import { gatewayFormSchema, type GatewayFormInput } from "@/lib/gateway/form";
import { GatewaySaveError, saveGateway } from "@/server/services/gateways";
import { findShopsByPhone, MoveShopsError, moveShopsToSite } from "@/server/services/gateway-moves";
import { UserFacingError } from "@/lib/user-facing-error";

const idSchema = z.string().regex(/^[a-f0-9]{24}$/).nullable();

/**
 * Admin › Settings › Sites: create or update one gateway (e.g. Faridabad) —
 * its address, shop codes, price rules, switches and team. Owner-level
 * setting, so it needs Manage settings.
 */
export async function saveGatewayAction(
  id: string | null,
  input: GatewayFormInput,
): Promise<ActionResult<{ id: string }>> {
  return adminAction<{ id: string }>("gateways", PERMISSIONS.SETTINGS_MANAGE, async (admin) => {
    // A team member limited to one site must never be able to rewrite sites.
    if (admin.gatewayIds.length > 0) {
      return { ok: false, error: "Only the owner team can change site settings." };
    }
    const gatewayId = idSchema.parse(id);
    const form = gatewayFormSchema.parse(input);
    let saved: { id: string };
    try {
      saved = await saveGateway(gatewayId, form);
    } catch (error) {
      if (error instanceof GatewaySaveError) throw new UserFacingError(error.message);
      throw error;
    }
    await writeAudit({
      actorType: "admin",
      actorId: admin.adminId,
      action: gatewayId ? "gateway.update" : "gateway.create",
      entity: "Gateway",
      entityId: saved.id,
      // Codes stay out of the log (they are shared by hand); rules and
      // switches are what an audit reader needs.
      diff: {
        name: form.name,
        host: form.host,
        isActive: form.isActive,
        codes: form.entryCodes.length,
        rules: form.priceRules.map((r) => ({ scope: r.scope, kind: r.kind, value: r.value, sku: r.sku, targetId: r.targetId })),
        switches: {
          deliveryCharge: form.deliveryCharge,
          billingGroups: form.billingGroups,
          coupons: form.coupons,
          priceOffers: form.priceOffers,
        },
        team: form.teamAdminIds,
      },
    });
    revalidatePath("/admin/settings/sites");
    return { ok: true, id: saved.id };
  });
}

const moveSchema = z.object({
  customerIds: z.array(z.string().regex(/^[a-f0-9]{24}$/)).min(1).max(500),
  /** Target site, or null for the main site. */
  gatewayId: idSchema,
});

/**
 * Settings › Sites › <site>: move shops onto this site (e.g. old Faridabad
 * shops that signed up on the main site) or back to the main site. Needs
 * Edit customers; a team member limited to one site can only move shops
 * between the main site and their own site.
 */
export async function moveShopsToSiteAction(input: unknown): Promise<ActionResult<{ moved: number }>> {
  return adminAction<{ moved: number }>("gateways.move", PERMISSIONS.CUSTOMERS_EDIT, async (admin) => {
    const { customerIds, gatewayId } = moveSchema.parse(input);
    if (admin.gatewayIds.length > 0 && gatewayId && !admin.gatewayIds.includes(gatewayId)) {
      return { ok: false, error: "You can only move shops to your own site." };
    }
    let moved = 0;
    try {
      ({ moved } = await moveShopsToSite(customerIds, gatewayId));
    } catch (error) {
      if (error instanceof MoveShopsError) throw new UserFacingError(error.message);
      throw error;
    }
    await writeAudit({
      actorType: "admin",
      actorId: admin.adminId,
      action: "gateway.move_shops",
      entity: "Gateway",
      entityId: gatewayId ?? "main",
      diff: { to: gatewayId ?? "main", customerIds, moved },
    });
    revalidatePath("/admin/settings/sites");
    revalidatePath("/admin/customers");
    return { ok: true, moved };
  });
}

/** Settings › Sites › <site>: look a shop up by mobile number to move it. */
export async function findShopsByPhoneAction(input: unknown): Promise<ActionResult<{ shops: Awaited<ReturnType<typeof findShopsByPhone>> }>> {
  return adminAction("gateways.find", PERMISSIONS.CUSTOMERS_EDIT, async () => {
    const { phone } = z.object({ phone: z.string().max(20) }).parse(input);
    return { ok: true, shops: await findShopsByPhone(phone) };
  });
}
