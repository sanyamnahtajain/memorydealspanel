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
  getOfferFeedback,
  getOfferPage,
  getOfferProgress,
  listOffers,
  previewAudience,
  type OfferAudiencePreview,
} from "@/server/services/access-offer";
import { getMessageKit, listMessageTemplates } from "@/server/services/message-templates";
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
  searchParams: Promise<{ id?: string; tab?: string; page?: string }>;
}) {
  const viewer = await requireAdminPage();
  await assertPermission(viewer, PERMISSIONS.CUSTOMERS_VIEW);
  const sp = await searchParams;
  const now = new Date();
  const [offer, canManage, canEdit, all, kit, templates] = await Promise.all([
    sp.id ? getOffer(sp.id, now) : getLiveOffer(now),
    can(viewer, PERMISSIONS.CUSTOMERS_APPROVE),
    can(viewer, PERMISSIONS.SETTINGS_MANAGE),
    listOffers(now),
    getMessageKit(),
    listMessageTemplates(),
  ]);
  if (sp.id && !offer) notFound();

  const messages = { kit, own: templates.filter((t) => t.inUse), canEdit };

  let body: React.ReactNode;
  if (offer) {
    const [progress, feedback] = await Promise.all([getOfferProgress(offer, now), getOfferFeedback(offer)]);
    const asked = parseOfferTab(sp.tab);
    const tab = !offer.live && asked === "today" ? "ordered" : asked;
    const shops = tab === "feedback" ? null : await getOfferPage(offer, progress, { tab, page: Number(sp.page) || 1 }, now);
    body = (
      <OfferBoard
        offer={offer}
        progress={progress}
        tab={tab}
        shops={shops}
        feedback={feedback}
        messages={messages}
        now={now.getTime()}
        canManage={canManage}
      />
    );
  } else if (canManage) {
    const previews = await Promise.all(OFFER_AUDIENCES.map(async (a) => [a, await previewAudience(a, now)] as const));
    const december = shortIstDate(now).endsWith("Dec");
    body = (
      <OfferSetup
        previews={Object.fromEntries(previews) as Record<OfferAudience, OfferAudiencePreview>}
        messages={messages}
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
              ? "Open today's shops, then message and call each one. Tomorrow brings the next ones."
              : "Each day, let the next few shops whose access ended see prices again. Any order adds 30 more days."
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
