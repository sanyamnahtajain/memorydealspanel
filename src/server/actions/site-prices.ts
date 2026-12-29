"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { adminAction, type ActionResult } from "@/server/actions/admin-action";
import { PERMISSIONS } from "@/lib/permissions";
import { writeAudit } from "@/server/security/audit";
import { UserFacingError } from "@/lib/user-facing-error";
import * as XLSX from "xlsx";
import { SitePriceError, loadSitePriceSheetRows, setSitePrices, sitePriceHeader } from "@/server/services/site-prices";
import { beautifyXlsx } from "@/server/services/xlsx-friendly";

const objectId = z.string().regex(/^[a-f0-9]{24}$/);

const entriesSchema = z
  .array(
    z.object({
      productId: objectId,
      variantId: objectId.nullable().optional(),
      pricePaise: z.number().int().nullable(),
    }),
  )
  .min(1)
  .max(5000);

/**
 * Set or remove hand-set site prices (product page card and bulk-edit grid).
 * Needs Edit products. A team member limited to some sites may price only
 * those sites.
 */
export async function saveSitePricesAction(
  gatewayId: string,
  entries: z.input<typeof entriesSchema>,
): Promise<ActionResult<{ set: number; removed: number }>> {
  return adminAction<{ set: number; removed: number }>("site-prices", PERMISSIONS.PRODUCTS_EDIT, async (admin) => {
    const site = objectId.parse(gatewayId);
    const list = entriesSchema.parse(entries);
    if (admin.gatewayIds.length > 0 && !admin.gatewayIds.includes(site)) {
      return { ok: false, error: "You can set prices only for your own site." };
    }
    let res: { set: number; removed: number };
    try {
      res = await setSitePrices(site, list);
    } catch (error) {
      if (error instanceof SitePriceError) throw new UserFacingError(error.message);
      throw error;
    }
    await writeAudit({
      actorType: "admin",
      actorId: admin.adminId,
      action: "gateway.site-prices",
      entity: "Gateway",
      entityId: site,
      diff: {
        set: res.set,
        removed: res.removed,
        // Small edits keep the exact prices; a big paste keeps counts only.
        entries: list.length <= 50 ? list : undefined,
      },
    });
    for (const productId of new Set(list.map((e) => e.productId))) {
      if (list.length <= 20) revalidatePath(`/admin/products/${productId}`);
    }
    return { ok: true, ...res };
  });
}

/**
 * The site-price worklist for Raj: one row per product (or variant) with its
 * SKU, name, brand and main price for reference, and an empty "<Site> price"
 * column to fill. Re-upload it on Import: only the site prices change.
 */
export async function downloadSitePriceSheetAction(
  gatewayId: string,
  onlyMissing: boolean,
): Promise<ActionResult<{ filename: string; base64: string; rows: number }>> {
  return adminAction<{ filename: string; base64: string; rows: number }>("site-prices", PERMISSIONS.PRODUCTS_EDIT, async (admin) => {
    const site = objectId.parse(gatewayId);
    if (admin.gatewayIds.length > 0 && !admin.gatewayIds.includes(site)) {
      return { ok: false, error: "You can download prices only for your own site." };
    }
    const data = await loadSitePriceSheetRows(site, onlyMissing === true);
    if (!data) return { ok: false, error: "Unknown site." };
    const header = sitePriceHeader(data.siteName);
    const aoa: (string | number)[][] = [
      ["SKU", "Product (reference)", "Brand (reference)", "Main price ₹ (reference)", header],
      ...data.rows.map((r) => [r.sku, r.name, r.brand, r.mainPricePaise / 100, r.sitePricePaise == null ? "" : r.sitePricePaise / 100]),
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "Prices");
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ["How to use this sheet"],
        [`1. Fill the "${header}" column in rupees (round figures). Leave a cell empty to keep it as it is; type - to remove a price.`],
        ["2. Do not change the SKU column. The other columns are only for reference and are not saved."],
        ["3. Admin › Import › upload this file › Preview › Save site prices."],
      ]),
      "How to use",
    );
    const bytes = await beautifyXlsx(new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" })));
    const slug = data.siteName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "site";
    const stamp = new Date().toISOString().slice(0, 10);
    return {
      ok: true,
      rows: data.rows.length,
      filename: `${slug}-prices-${onlyMissing ? "missing" : "all"}-${stamp}.xlsx`,
      base64: Buffer.from(bytes).toString("base64"),
    };
  });
}
