"use server";

import { assertCustomerInScope, customerScopeMatch } from "@/server/auth/gateway-scope";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { PERMISSIONS } from "@/lib/permissions";
import { limit } from "@/server/security/ratelimit";
import { objectIdSchema } from "@/lib/schemas/shared";
import {
  ACCESS_VIEWS,
  CONTACT_FILTERS,
  COPY_LIST_MAX,
  copyableList,
  type CartLineInfo,
  type FollowUpSummary,
} from "@/lib/access-board";
import { followUpSchema, parseNextDate } from "@/lib/access-board-input";
import {
  getAccessBoardPage,
  listFollowUps,
  logFollowUp,
} from "@/server/services/access-board";
import { listCartLines } from "@/server/services/cart-summary";
import { adminAction, type ActionResult } from "./admin-action";

/**
 * Admin → Shop access actions: log a follow-up (WhatsApp tap / call / note),
 * read a shop's follow-up history, and build the copyable list for a view.
 * Reads and follow-ups need CUSTOMERS_VIEW — the same staff who see the list
 * are the ones calling the shops.
 */

export async function logFollowUpAction(
  input: z.input<typeof followUpSchema>,
): Promise<ActionResult<{ followUp: FollowUpSummary }>> {
  return adminAction<{ followUp: FollowUpSummary }>("access-board", PERMISSIONS.CUSTOMERS_VIEW, async (admin) => {
    const rl = await limit(admin.adminId, { points: 120, window: 60 }, "follow-up");
    if (!rl.ok) return { ok: false, error: "Too many updates at once. Wait a moment." };

    const v = followUpSchema.parse(input);
    await assertCustomerInScope(admin, v.customerId);
    const now = new Date();
    const followUp = await logFollowUp(
      admin,
      {
        customerId: v.customerId,
        channel: v.channel,
        outcome: v.outcome,
        note: v.note ?? null,
        nextAt: v.nextDate ? parseNextDate(v.nextDate, now) : null,
      },
      now,
    );
    revalidatePath("/admin/access");
    return { ok: true, followUp };
  });
}

export async function followUpHistoryAction(input: {
  customerId: string;
}): Promise<ActionResult<{ history: FollowUpSummary[] }>> {
  return adminAction("access-board", PERMISSIONS.CUSTOMERS_VIEW, async (admin) => {
    const customerId = objectIdSchema.parse(input.customerId);
    await assertCustomerInScope(admin, customerId);
    return { ok: true, history: await listFollowUps(customerId) };
  });
}

export async function cartLinesAction(input: { customerId: string }): Promise<ActionResult<{ lines: CartLineInfo[] }>> {
  return adminAction<{ lines: CartLineInfo[] }>("access-board", PERMISSIONS.CUSTOMERS_VIEW, async (admin) => {
    const customerId = objectIdSchema.parse(input.customerId);
    await assertCustomerInScope(admin, customerId);
    return { ok: true, lines: await listCartLines(customerId) };
  });
}

const copySchema = z.object({
  view: z.enum(ACCESS_VIEWS),
  contact: z.enum(CONTACT_FILTERS).optional(),
  search: z.string().max(80).optional(),
});

export async function copyAccessListAction(
  input: z.input<typeof copySchema>,
): Promise<ActionResult<{ text: string; count: number }>> {
  return adminAction("access-board", PERMISSIONS.CUSTOMERS_VIEW, async (admin) => {
    const q = copySchema.parse(input);
    const now = new Date();
    const page = await getAccessBoardPage(
      { ...q, page: 1, pageSize: COPY_LIST_MAX, scope: customerScopeMatch(admin) },
      now,
    );
    return { ok: true, text: copyableList(q.view, page.rows, page.total, now), count: page.total };
  });
}
