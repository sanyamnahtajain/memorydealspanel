import type { Metadata } from "next";

import { requireAdminPage } from "@/server/auth/require-admin-page";
import { assertPermission } from "@/server/auth/require-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { AdminShell } from "@/components/shell/AdminShell";
import { PageHeader, StatCard } from "@/components/common";
import { getAccessBoardCounts, getAccessBoardPage } from "@/server/services/access-board";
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
  searchParams: Promise<{ view?: string; contact?: string; q?: string; page?: string }>;
}) {
  const viewer = await requireAdminPage();
  await assertPermission(viewer, PERMISSIONS.CUSTOMERS_VIEW);

  const sp = await searchParams;
  const view = parseAccessView(sp.view);
  const contact = parseContactFilter(sp.contact);
  const search = (sp.q ?? "").trim().slice(0, 80);
  const pageNum = Number(sp.page ?? "1");
  const page = Number.isFinite(pageNum) && pageNum > 0 ? Math.trunc(pageNum) : 1;

  const now = new Date();
  const [list, counts] = await Promise.all([
    getAccessBoardPage({ view, contact, search, page, pageSize: ACCESS_PAGE_SIZE }, now),
    getAccessBoardCounts(now),
  ]);
  const shops = counts.active - counts.neverExpires;

  return (
    <AdminShell title="Shop access">
      <div className="space-y-6">
        <PageHeader
          title="Shop access"
          description="Who can see prices, whose access is ending, and who to call. WhatsApp reminders and calls are logged so the team never double-calls a shop."
        />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard
            size="compact"
            label="Active shops"
            value={shops}
            deltaLabel={counts.neverExpires ? `+${counts.neverExpires} never expire` : "Can see prices now"}
          />
          <StatCard size="compact" label="Ends tomorrow" value={counts.tomorrow} deltaLabel={`${counts.today} end today`} />
          <StatCard size="compact" label="Follow-ups due" value={counts.due} deltaLabel="Today or overdue" />
          <StatCard size="compact" label="Win back" value={counts.winback} deltaLabel="Past buyers, access ended" />
        </div>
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
          now={now.getTime()}
        />
      </div>
    </AdminShell>
  );
}
