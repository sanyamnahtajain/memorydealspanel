import type { Metadata } from "next";
import { GatewayPick } from "@/components/admin/gateway/GatewayPick";
import { customerScopeMatch, gatewayPickFor, isScoped } from "@/server/auth/gateway-scope";
import { listGatewaysCached } from "@/server/services/gateways";
import Link from "next/link";
import { ChevronRight, Megaphone } from "lucide-react";

import { requireAdminPage } from "@/server/auth/require-admin-page";
import { assertPermission, can } from "@/server/auth/require-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { AdminShell } from "@/components/shell/AdminShell";
import { PageHeader } from "@/components/common";
import { getAccessBoardCounts, getAccessBoardPage } from "@/server/services/access-board";
import { getMessageKit } from "@/server/services/message-templates";
import { getLiveOffer } from "@/server/services/access-offer";
import { ACCESS_PAGE_SIZE, parseAccessView, parseContactFilter } from "@/lib/access-board";
import { AccessBoardView } from "@/components/admin/access/AccessBoardView";

export const metadata: Metadata = {
  title: "Shop access — MemoryDeals Admin",
  robots: { index: false, follow: false },
};

// Always live: the lists are "as of right now".
export const dynamic = "force-dynamic";

/**
 * Shop access — the team's daily follow-up board: who can see prices, whose
 * access ends today / tomorrow / this week, follow-ups due, past buyers to
 * win back, shops that lapsed — with WhatsApp reminders and call logging.
 */
export default async function AdminAccessPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; contact?: string; q?: string; page?: string; gw?: string }>;
}) {
  const viewer = await requireAdminPage();
  await assertPermission(viewer, PERMISSIONS.CUSTOMERS_VIEW);

  const sp = await searchParams;
  const view = parseAccessView(sp.view);
  const contact = parseContactFilter(sp.contact);
  const search = (sp.q ?? "").trim().slice(0, 80);
  const pageNum = Number(sp.page ?? "1");
  const page = Number.isFinite(pageNum) && pageNum > 0 ? Math.trunc(pageNum) : 1;

  // Gateway scope (Vivek and Bittu: Faridabad only) + Main / Faridabad switch.
  const { pick, options: gwOptions } = gatewayPickFor(viewer, await listGatewaysCached(), sp.gw);
  const scope = customerScopeMatch(viewer, pick);

  const now = new Date();
  const [list, counts, offer, canManage, kit] = await Promise.all([
    getAccessBoardPage({ view, contact, search, page, pageSize: ACCESS_PAGE_SIZE, scope }, now),
    getAccessBoardCounts(now, scope),
    getLiveOffer(now),
    can(viewer, PERMISSIONS.CUSTOMERS_APPROVE),
    getMessageKit(),
  ]);

  return (
    <AdminShell title="Shop access">
      <div className="space-y-6">
        <PageHeader
          title="Shop access"
          description="Who can see prices, whose access is ending, and who to call. WhatsApp reminders and calls are logged so the team never double-calls a shop."
        />
        {(offer || canManage) && !isScoped(viewer) ? (
          <Link
            href="/admin/access/offer"
            className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Megaphone aria-hidden className="size-5 shrink-0 text-primary" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">
                {offer ? `${offer.name} is running` : "Open prices for a few days"}
              </span>
              <span className="block text-xs text-muted-foreground">
                {offer
                  ? offer.openedToday
                    ? "Today's shops are open. Message and call them."
                    : "Today's shops aren't open yet"
                  : "Bring back shops whose access ended"}
              </span>
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        ) : null}
        <GatewayPick
          options={gwOptions}
          active={pick}
          hrefFor={(v) => {
            const q = new URLSearchParams();
            if (sp.view) q.set("view", sp.view);
            if (v !== "all") q.set("gw", v);
            const qs = q.toString();
            return qs ? `/admin/access?${qs}` : "/admin/access";
          }}
        />
        <AccessBoardView
          view={view}
          contact={contact}
          search={search}
          rows={list.rows}
          counts={counts}
          page={list.page}
          pageCount={list.pageCount}
          total={list.total}
          pageSize={list.pageSize}
          kit={kit}
          now={now.getTime()}
        />
      </div>
    </AdminShell>
  );
}
