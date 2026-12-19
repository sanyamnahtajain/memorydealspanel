import type { Metadata } from "next";

import { requirePermissionPage } from "@/server/auth/permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { getStoreFacts, listMessageTemplates } from "@/server/services/message-templates";
import { AdminShell } from "@/components/shell/AdminShell";
import { PageHeader } from "@/components/common";
import { TemplatesManager } from "@/components/admin/messages/TemplatesManager";

export const metadata: Metadata = {
  title: "Message templates — MemoryDeals Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/** Admin › Message templates — the texts behind every WhatsApp button. */
export default async function AdminMessagesPage() {
  await requirePermissionPage(PERMISSIONS.SETTINGS_MANAGE);
  const [templates, facts] = await Promise.all([listMessageTemplates(), getStoreFacts()]);
  return (
    <AdminShell title="Message templates">
      <div className="space-y-6">
        <PageHeader
          title="Message templates"
          description="The WhatsApp messages your team sends. WhatsApp opens with the message ready; you still press Send."
        />
        <TemplatesManager templates={templates} facts={facts} />
      </div>
    </AdminShell>
  );
}
