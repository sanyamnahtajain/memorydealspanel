import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { requireAdminPage } from "@/server/auth/require-admin-page";
import { assertPermission, can } from "@/server/auth/require-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { shortIstDate } from "@/lib/access-board";
import { OFFER_AUDIENCES, parseOfferTab, type OfferAudience } from "@/lib/access-offer";
import {
  getLiveOffer,
  getOffer,
  getOfferPage,
  getOfferProgress,
  leftToday,
  listOffers,
  listPossibleSenders,
  previewAudience,
  totalProgress,
  type OfferAudiencePreview,
} from "@/server/services/access-offer";
import { AdminShell } from "@/components/shell/AdminShell";
import { EmptyState, PageHeader } from "@/components/common";
import { OfferBoard } from "@/components/admin/access/OfferBoard";
import { OfferSetup } from "@/components/admin/access/OfferSetup";

export const metadata: Metadata = {
  title: "Price offer — MemoryDeals Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Price offer. `?id=` opens a given offer; otherwise the running one, or the
 * form to start one when none is running.
 */
export default async function AdminOfferPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; list?: string; tab?: string; page?: string }>;
}) {
  const viewer = await requireAdminPage();
  await assertPermission(viewer, PERMISSIONS.CUSTOMERS_VIEW);
  const sp = await searchParams;
  const now = new Date();
  const [offer, canManage, all] = await Promise.all([
    sp.id ? getOffer(sp.id, now) : getLiveOffer(now),
    can(viewer, PERMISSIONS.CUSTOMERS_APPROVE),
    listOffers(now),
  ]);
  if (sp.id && !offer) notFound();

  let body: React.ReactNode;
  if (offer) {
    const lists = await getOfferProgress(offer, now);
    // Open on the viewer's own list; `?list=` shows a colleague's (to help out).
    const mine = offer.senders.findIndex((x) => x.adminId === viewer.adminId);
    const picked = sp.list !== undefined && lists[Number(sp.list)] ? Number(sp.list) : Math.max(0, mine);
    const asked = parseOfferTab(sp.tab);
    const tab = !offer.live && asked === "today" ? "ordered" : asked;
    const { total: rowTotal, ...shops } = await getOfferPage(offer, lists, { list: picked, tab, page: Number(sp.page) || 1 }, now);
    body = (
      <OfferBoard
        offer={offer}
        total={totalProgress(lists)}
        lists={lists}
        list={picked}
        leftToday={leftToday(offer, lists[picked])}
        tab={tab}
        {...shops}
        rowTotal={rowTotal}
        now={now.getTime()}
        canManage={canManage}
      />
    );
  } else if (canManage) {
    const [staff, previews] = await Promise.all([
      listPossibleSenders(),
      Promise.all(OFFER_AUDIENCES.map(async (a) => [a, await previewAudience(a, now)] as const)),
    ]);
    const december = shortIstDate(now).endsWith("Dec");
    body = (
      <OfferSetup
        previews={Object.fromEntries(previews) as Record<OfferAudience, OfferAudiencePreview>}
        staff={staff}
        me={viewer.adminId}
        defaultName={december ? "Christmas offer" : "Special offer"}
        now={now.getTime()}
      />
    );
  } else {
    body = (
      <EmptyState
        illustration="empty-box"
        title="No offer is running"
        description="Someone who can approve access can start one."
      />
    );
  }

  const others = all.filter((o) => o.id !== offer?.id);
  return (
    <AdminShell title="Price offer">
      <div className="space-y-6">
        <PageHeader
          title={offer ? offer.name : "Open prices for a few days"}
          description={
            offer
              ? "Message today's shops from here. Who was messaged and who ordered updates by itself."
              : "Let shops whose access ended see prices again until a day you pick. Any order adds 30 more days."
          }
        />
        {body}
        {others.length > 0 ? (
          <section className="space-y-2">
            <h2 className="text-sm font-semibold">Other offers</h2>
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {others.map((o) => (
                <li key={o.id}>
                  <Link
                    href={`/admin/access/offer?id=${o.id}`}
                    className="flex min-h-12 items-center justify-between gap-3 px-4 py-2 text-sm hover:bg-muted"
                  >
                    <span className="min-w-0 truncate font-medium">{o.name}</span>
                    <span className="shrink-0 text-muted-foreground">
                      {o.live ? "Running now" : `${shortIstDate(new Date(o.startsAt))} to ${shortIstDate(new Date(o.endedAt ?? o.endsAt))}`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </AdminShell>
  );
}
