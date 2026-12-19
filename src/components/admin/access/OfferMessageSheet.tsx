"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { useIsMobile } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { messageProblem, offerClosesAt, type StoreFacts } from "@/lib/access-offer";
import { updateOfferMessageAction } from "@/server/actions/access-offer";
import type { OfferInfo } from "@/server/services/access-offer";

import { OfferMessageField } from "./OfferMessageField";

/** "Edit message" on a running offer. Applies to every message sent after it. */
export function OfferMessageSheet({ offer, facts, now }: { offer: OfferInfo; facts: StoreFacts; now: Date }) {
  const router = useRouter();
  const isMobile = useIsMobile();
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState(offer.message);
  const [saving, setSaving] = React.useState(false);

  async function save() {
    setSaving(true);
    const r = await updateOfferMessageAction({ id: offer.id, message: text }).catch(() => null);
    setSaving(false);
    if (!r || !r.ok) {
      toast.error(r ? r.error : "No connection. Please try again.");
      return;
    }
    toast.success("Message saved.");
    setOpen(false);
    router.refresh();
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        // Always start from what is saved, not from a draft someone abandoned.
        if (o) setText(offer.message);
        setOpen(o);
      }}
    >
      <SheetTrigger render={<Button variant="outline" size="sm">Edit message</Button>} />
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        className={cn("flex flex-col gap-0 p-0", isMobile ? "max-h-[92dvh] rounded-t-2xl" : "w-full sm:max-w-md")}
      >
        <SheetHeader className="border-b border-border px-5 pt-5 pb-4">
          <SheetTitle>Edit message</SheetTitle>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <OfferMessageField value={text} onChange={setText} facts={facts} closesAt={offerClosesAt(now, offer.daysEach)} now={now} />
        </div>
        <div className="border-t border-border px-5 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
          <Button
            onClick={save}
            disabled={saving || Boolean(messageProblem(text)) || text.trim() === offer.message}
            aria-busy={saving || undefined}
            className="h-11 w-full"
          >
            {saving ? <Spinner className="size-4" /> : null}
            Save message
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
