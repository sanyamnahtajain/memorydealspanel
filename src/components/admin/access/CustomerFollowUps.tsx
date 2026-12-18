"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { PhoneCall } from "lucide-react";

import { Button } from "@/components/ui/button";
import { FollowUpHistory, LogFollowUpSheet, type FollowUpTarget } from "./LogFollowUpSheet";

/**
 * Follow-ups inside the customer profile (Customers, Requests, Shop access):
 * the shop's call and WhatsApp history, and "Log call" — the same sheet and
 * rules as Shop access, so a call logged anywhere shows everywhere.
 */
export function CustomerFollowUps({ target }: { target: FollowUpTarget }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [formKey, setFormKey] = React.useState(0);
  const [reloadKey, setReloadKey] = React.useState(0);

  return (
    <section className="space-y-2" aria-labelledby={`follow-ups-${target.customerId}`}>
      <div className="flex items-center justify-between gap-2">
        <h3 id={`follow-ups-${target.customerId}`} className="text-sm font-semibold">
          Follow-ups
        </h3>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setFormKey((k) => k + 1);
            setOpen(true);
          }}
          aria-label={`Log a call with ${target.businessName}`}
        >
          <PhoneCall aria-hidden />
          Log call
        </Button>
      </div>
      <FollowUpHistory
        customerId={target.customerId}
        reloadKey={reloadKey}
        emptyText="No calls or WhatsApp reminders logged yet."
      />
      <LogFollowUpSheet
        formKey={formKey}
        entry={open ? target : null}
        open={open}
        onOpenChange={setOpen}
        onLogged={() => {
          setReloadKey((k) => k + 1);
          router.refresh();
        }}
      />
    </section>
  );
}
