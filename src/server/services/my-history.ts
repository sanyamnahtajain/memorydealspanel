import { formatPaise } from "@/lib/money";
import type { MyHistory } from "@/lib/my-history";
import { getAccessReview } from "@/server/services/access-review";

/**
 * A customer's own history (lib/my-history), from the same review the admin
 * decides on. `priceAccess` = canSeePrices(viewer): the money line is only
 * filled in for a viewer who can see prices right now.
 */
export async function buildMyHistory(customerId: string, priceAccess: boolean): Promise<MyHistory> {
  const { history: h } = await getAccessReview(customerId);
  return {
    ordersTotal: h.ordersTotal,
    lastOrderAt: h.lastOrderAt,
    requestsTotal: h.requestsTotal,
    approvalsTotal: h.approvalsTotal,
    approvalsSinceLastOrder: h.approvalsSinceLastOrder,
    spentLabel: priceAccess && h.ordersTotal > 0 ? formatPaise(h.valueTotalPaise) : null,
    priceAccess,
    removedAt: h.removedAt,
    removedReason: h.removedReason,
  };
}
