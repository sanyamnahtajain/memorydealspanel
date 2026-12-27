import type { Metadata } from "next";

import { requireAdminPage } from "@/server/auth/require-admin-page";
import { assertPermission, can } from "@/server/auth/require-permission";
import { isScoped } from "@/server/auth/gateway-scope";
import { PERMISSIONS } from "@/lib/permissions";
import { AdminShell } from "@/components/shell/AdminShell";
import { PageHeader } from "@/components/common";
import { getMessageKit } from "@/server/services/message-templates";
import { feedbackMessage } from "@/lib/message-templates";
import {
  getFeedbackSettings,
  listFeedbackAsked,
  listFeedbackDue,
} from "@/server/services/order-feedback";
import { FeedbackBoard } from "@/components/admin/feedback/FeedbackBoard";
import { FeedbackSettingsCard } from "@/components/admin/feedback/FeedbackSettingsCard";

export const metadata: Metadata = { title: "Feedback" };

/**
 * admin › Feedback — ask shops how their order went, a few days after it
 * went out, and keep what they said (src/lib/feedback.ts).
 */
export default async function AdminFeedbackPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const viewer = await requireAdminPage();
  await assertPermission(viewer, PERMISSIONS.CUSTOMERS_VIEW);
  const view = (await searchParams).view === "asked" ? "asked" : "due";
  const now = new Date();

  const [due, asked, settings, kit, canSettings] = await Promise.all([
    listFeedbackDue(viewer, now),
    listFeedbackAsked(viewer, now),
    getFeedbackSettings(),
    getMessageKit(),
    can(viewer, PERMISSIONS.SETTINGS_MANAGE),
  ]);

  const messages = Object.fromEntries(
    due.map((s) => [
      s.customerId,
      feedbackMessage(kit, {
        contactName: s.contactName,
        businessName: s.businessName,
        orderNumbers: s.orders.map((o) => o.orderNumber),
        sentAt: new Date(s.latestWentOutAt),
        site: s.site,
      }),
    ]),
  );

  return (
    <AdminShell title="Feedback">
      <div className="space-y-6">
        <PageHeader
          title="Feedback"
          description={
            settings.enabled
              ? `Shops show up here ${settings.daysAfterDispatch} days after their order went out. Send the WhatsApp message, then save what they said.`
              : "The feedback list is switched off."
          }
        />
        <FeedbackBoard
          view={view}
          shops={view === "due" ? due : asked}
          messages={messages}
          counts={{ due: due.length, asked: asked.length }}
          now={now.getTime()}
        />
        {canSettings && !isScoped(viewer) ? <FeedbackSettingsCard initial={settings} /> : null}
      </div>
    </AdminShell>
  );
}
