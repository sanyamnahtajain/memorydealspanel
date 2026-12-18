import type { Metadata } from "next";

import { requireAdminPage } from "@/server/auth/require-admin-page";
import { assertPermission } from "@/server/auth/require-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { AdminShell } from "@/components/shell/AdminShell";
import { PageHeader, StatCard } from "@/components/common";
import { getAccessBoard } from "@/server/services/access-board";
import { ACCESS_VIEWS, type AccessView } from "@/lib/access-board";
import { AccessBoardView } from "@/components/admin/access/AccessBoardView";

export const metadata: Metadata = {
  title: "Shop access — MemoryDeals Admin",
  robots: { index: false, follow: false },
};

// Always live: the lists are "as of right now".
export const dynamic = "force-dynamic";

function parseView(v: string | undefined): AccessView {
  return (ACCESS_VIEWS as readonly string[]).includes(v ?? "") ? (v as AccessView) : "tomorrow";
}

/**
 * Access board — the owner's daily list: who can see prices, whose access
 * ends today / tomorrow / this week, who lapsed without renewing; one tap to
 * WhatsApp each shop a reminder, one tap to copy the list for the team.
 */
export default async function AdminAccessPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const viewer = await requireAdminPage();
  await assertPermission(viewer, PERMISSIONS.CUSTOMERS_VIEW);

  const { view: raw } = await searchParams;
  const view = parseView(raw);
  const now = new Date();
  const board = await getAccessBoard(now);
  const entries = view === "active" ? board.active : view === "winback" ? board.winback : board.slices[view];
  const shops = board.counts.active - board.counts.neverExpires;

  return (
    <AdminShell title="Shop access">
      <div className="space-y-6">
        <PageHeader
          title="Shop access"
          description="Kaun website pe price dekh raha hai, kiska access kab khatam ho raha hai — aur ek tap mein WhatsApp reminder."
        />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard
            size="compact"
            label="Active shops"
            value={shops}
            deltaLabel={board.counts.neverExpires ? `+${board.counts.neverExpires} never expire` : "can see prices now"}
          />
          <StatCard size="compact" label="Ends tomorrow" value={board.counts.tomorrow} deltaLabel={`${board.counts.today} end today`} />
          <StatCard size="compact" label="Ends this week" value={board.counts.week} deltaLabel="after tomorrow" />
          <StatCard
            size="compact"
            label="Past buyers, access ended"
            value={board.counts.winback}
            deltaLabel={`${board.counts.lapsed} ended in the last 7 days`}
          />
        </div>
        <AccessBoardView
          view={view}
          entries={entries}
          counts={{ ...board.counts, active: board.counts.active }}
          now={now.getTime()}
        />
      </div>
    </AdminShell>
  );
}
