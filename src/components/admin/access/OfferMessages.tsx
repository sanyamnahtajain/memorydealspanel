"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import { MessagePreview, TemplateSheet } from "@/components/admin/messages/TemplateSheet";
import { messageUse, type MessageUse } from "@/lib/message-templates";
import type { MessageKit } from "@/lib/message-templates";
import type { OfferAudience } from "@/lib/access-offer";
import type { MessageTemplateInfo } from "@/server/services/message-templates";

const USES: Record<OfferAudience, readonly MessageUse[]> = {
  PAST_BUYERS: ["OFFER_PAST_BUYER", "OFFER_LAST_DAYS"],
  NEVER_ORDERED: ["OFFER_NEVER_ORDERED", "OFFER_LAST_DAYS"],
  EVERYONE: ["OFFER_PAST_BUYER", "OFFER_NEVER_ORDERED", "OFFER_LAST_DAYS"],
};

/** The messages an offer sends, with an edit button that opens the same editor
 *  as Admin → Message templates. */
export function OfferMessages({
  audience,
  kit,
  own,
  canEdit,
}: {
  audience: OfferAudience;
  kit: MessageKit;
  /** The team's own offer texts that are in use. */
  own: MessageTemplateInfo[];
  canEdit: boolean;
}) {
  const [editing, setEditing] = React.useState<MessageUse | null>(null);
  const current = editing ? own.find((t) => t.use === editing) : undefined;
  return (
    <section className="space-y-2" aria-labelledby="offer-messages">
      <h2 id="offer-messages" className="text-sm font-medium">
        WhatsApp messages
      </h2>
      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {USES[audience].map((use) => (
          <li key={use}>
            <details>
              <summary className="flex min-h-12 cursor-pointer items-center px-4 py-2 text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{messageUse(use).label}</span>
                  <span className="block text-xs text-muted-foreground">{messageUse(use).when}</span>
                </span>
                <span className="text-xs font-medium text-primary">View</span>
              </summary>
              <div className="space-y-3 px-4 pb-4">
                <MessagePreview text={kit.texts[use]} facts={kit.facts} />
                {canEdit ? (
                  <Button variant="outline" size="sm" onClick={() => setEditing(use)} aria-label={`Edit ${messageUse(use).label}`}>
                    Edit message
                  </Button>
                ) : null}
              </div>
            </details>
          </li>
        ))}
      </ul>
      <TemplateSheet
        draft={editing ? { id: current?.id, use: editing, name: current?.name ?? "Our message", body: kit.texts[editing] } : null}
        facts={kit.facts}
        onClose={() => setEditing(null)}
      />
    </section>
  );
}
