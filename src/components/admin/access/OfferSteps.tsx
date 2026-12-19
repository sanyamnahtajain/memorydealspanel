"use client";

import { Check, Circle } from "lucide-react";

import { cn } from "@/lib/utils";
import { OFFER_STEPS, OFFER_STEP_LABEL } from "@/lib/access-offer";

/**
 * The three touches a shop gets in an offer, with a tick for each one done.
 * Message and Call tick themselves when their buttons are used; a group
 * message is sent outside the app, so that one is ticked by tapping it.
 */
export function OfferSteps({
  shop,
  done,
  onGroupSent,
}: {
  shop: string;
  done: readonly string[];
  onGroupSent: () => void;
}) {
  return (
    <div className="mt-2 flex gap-2" role="group" aria-label={`Steps for ${shop}`}>
      {OFFER_STEPS.map((step) => {
        const on = done.includes(step);
        const label = OFFER_STEP_LABEL[step];
        const Icon = on ? Check : Circle;
        const look = cn(
          "inline-flex h-9 flex-1 whitespace-nowrap items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium sm:flex-none sm:px-3",
          on ? "bg-success/10 text-success" : "bg-muted/60 text-muted-foreground",
        );
        if (step === "GROUP" && !on) {
          return (
            <button
              key={step}
              type="button"
              onClick={onGroupSent}
              aria-label={`Mark the group message to ${shop} as sent`}
              className={cn(look, "border border-dashed border-border bg-background outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50")}
            >
              <Icon aria-hidden className="size-3.5" />
              {label}
            </button>
          );
        }
        return (
          <span key={step} className={look}>
            <Icon aria-hidden className="size-3.5" />
            {label}
            <span className="sr-only">{on ? " done" : " not done"}</span>
          </span>
        );
      })}
    </div>
  );
}
