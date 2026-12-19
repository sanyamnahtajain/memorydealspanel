"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmSheet } from "@/components/common";
import { ChoiceChips } from "@/components/common/ChoiceChips";
import { compactRupees, plural, shortIstDate } from "@/lib/access-board";
import {
  AUDIENCE_HINT,
  AUDIENCE_LABEL,
  DAILY_TARGETS,
  DEFAULT_DAILY_TARGET,
  DEFAULT_OFFER_DAYS,
  OFFER_AUDIENCES,
  OFFER_DAYS,
  defaultOfferMessage,
  messageProblem,
  offerPlan,
  type OfferAudience,
  type StoreFacts,
} from "@/lib/access-offer";
import { startOfferAction } from "@/server/actions/access-offer";
import type { OfferAudiencePreview } from "@/server/services/access-offer";

import { OfferMessageField } from "./OfferMessageField";

/** Start a price offer: who, how many a day, how long each, then open day one. */
export function OfferSetup({
  previews,
  facts,
  defaultName,
  now,
}: {
  previews: Record<OfferAudience, OfferAudiencePreview>;
  facts: StoreFacts;
  defaultName: string;
  now: number;
}) {
  const router = useRouter();
  const at = React.useMemo(() => new Date(now), [now]);
  const [name, setName] = React.useState(defaultName);
  const [audience, setAudience] = React.useState<OfferAudience>("PAST_BUYERS");
  const [days, setDays] = React.useState<(typeof OFFER_DAYS)[number]>(DEFAULT_OFFER_DAYS);
  const [perDay, setPerDay] = React.useState<(typeof DAILY_TARGETS)[number]>(DEFAULT_DAILY_TARGET);

  const [message, setMessage] = React.useState(() => defaultOfferMessage("PAST_BUYERS"));

  const p = previews[audience];
  const plan = offerPlan(p.shops, perDay, days, at);
  const first = Math.min(p.shops, perDay);
  const ready = p.shops > 0 && name.trim().length >= 3 && !messageProblem(message);

  function pickAudience(next: OfferAudience) {
    // The starting text differs per group; never touch text someone has edited.
    if (message === defaultOfferMessage(audience)) setMessage(defaultOfferMessage(next));
    setAudience(next);
  }

  async function open() {
    const r = await startOfferAction({ name, audience, message, dailyTarget: perDay, daysEach: days }).catch(() => null);
    if (!r || !r.ok) {
      toast.error(r ? r.error : "No connection. Please try again.");
      throw new Error("not opened");
    }
    toast.success(`Prices are open for ${plural(r.opened, "shop")}.`);
    router.replace(`/admin/access/offer?id=${r.id}`);
    router.refresh();
    // The button sits at the bottom; the running offer starts at the top.
    window.scrollTo({ top: 0 });
  }

  return (
    <div className="max-w-xl space-y-6">
      <div className="space-y-2">
        <p id="offer-who" className="text-sm font-medium">
          Who gets it
        </p>
        <div role="radiogroup" aria-labelledby="offer-who" className="grid gap-2">
          {OFFER_AUDIENCES.map((a) => {
            const on = a === audience;
            return (
              <button
                key={a}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => pickAudience(a)}
                className={cn(
                  "rounded-xl border p-3 text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                  on ? "border-primary bg-primary/5" : "border-border bg-background hover:bg-muted",
                )}
              >
                <span className="flex items-baseline justify-between gap-2 font-medium">
                  {AUDIENCE_LABEL[a]}
                  <span className="tabular-nums">{previews[a].shops}</span>
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{AUDIENCE_HINT[a]}</span>
              </button>
            );
          })}
        </div>
        {p.shops > 0 ? (
          <p className="text-sm text-muted-foreground">
            {p.pastValuePaise > 0 ? `They bought ${compactRupees(p.pastValuePaise)} before. ` : ""}
            {`Includes ${p.sample.slice(0, 3).join(", ")}${p.shops > 3 ? ` and ${p.shops - 3} more` : ""}.`}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">No shop is in this group right now.</p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="offer-name">Offer name</Label>
        <Input id="offer-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} className="h-11 text-base" />
        <p className="text-xs text-muted-foreground">Only your team sees this name.</p>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Shops per day</p>
        <ChoiceChips
          label="Shops per day"
          options={DAILY_TARGETS.map((n) => ({ value: n, label: String(n) }))}
          value={perDay}
          onChange={setPerDay}
        />
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Days each shop gets</p>
        <ChoiceChips
          label="Days each shop gets"
          options={OFFER_DAYS.map((n) => ({ value: n, label: String(n) }))}
          value={days}
          onChange={setDays}
        />
      </div>

      {p.shops > 0 ? (
        <p className="rounded-xl bg-muted/60 p-3 text-sm">
          The first {plural(first, "shop")} open today, till {shortIstDate(plan.firstCloses)}.
          {plan.batches > 1
            ? ` Open the next ones each day with one tap. All ${p.shops} take ${plan.batches} days: the last open on ${shortIstDate(plan.lastOpens)}, till ${shortIstDate(plan.lastCloses)}.`
            : ""}
        </p>
      ) : null}

      <OfferMessageField value={message} onChange={setMessage} facts={facts} closesAt={plan.firstCloses} now={at} />

      <ConfirmSheet
        title={`Open prices for ${plural(first, "shop")} now?`}
        description={`They can see prices and order till ${shortIstDate(plan.firstCloses)}. Prices stay the same; this adds no discount. Nobody is messaged automatically.`}
        confirmLabel="Open prices"
        onConfirm={open}
        trigger={
          <Button disabled={!ready} className="h-12 w-full text-base">
            {p.shops > 0 ? `Start and open ${plural(first, "shop")}` : "Start"}
          </Button>
        }
      />
    </div>
  );
}
