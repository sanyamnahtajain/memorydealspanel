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
import { DayStrip, dayKeyLabel, istDateKey } from "@/components/common/DayStrip";
import { compactRupees, plural } from "@/lib/access-board";
import {
  AUDIENCE_HINT,
  AUDIENCE_LABEL,
  DAILY_TARGETS,
  DEFAULT_DAILY_TARGET,
  OFFER_AUDIENCES,
  OFFER_DEFAULT_DAYS,
  OFFER_MAX_DAYS,
  daysToMessage,
  type OfferAudience,
  type OfferSender,
} from "@/lib/access-offer";
import { openOfferAction } from "@/server/actions/access-offer";
import type { OfferAudiencePreview } from "@/server/services/access-offer";

/** Start a price offer: who, until when, how many messages a day, then open. */
export function OfferSetup({
  previews,
  staff,
  me,
  defaultName,
  now,
}: {
  previews: Record<OfferAudience, OfferAudiencePreview>;
  /** Staff who can be given a list, and the one looking at this page. */
  staff: OfferSender[];
  me: string;
  defaultName: string;
  now: number;
}) {
  const router = useRouter();
  const at = React.useMemo(() => new Date(now), [now]);
  const [name, setName] = React.useState(defaultName);
  const [audience, setAudience] = React.useState<OfferAudience>("PAST_BUYERS");
  const [endDay, setEndDay] = React.useState(() => istDateKey(at, OFFER_DEFAULT_DAYS));
  const [senderIds, setSenderIds] = React.useState<string[]>([me]);
  const [perDay, setPerDay] = React.useState<(typeof DAILY_TARGETS)[number]>(DEFAULT_DAILY_TARGET);

  const p = previews[audience];
  const days = endDay ? Array.from({ length: OFFER_MAX_DAYS + 1 }, (_, i) => i).find((i) => istDateKey(at, i) === endDay)! + 1 : 0;
  const teamPerDay = perDay * senderIds.length;
  const reach = Math.min(p.shops, teamPerDay * days);
  const ready = p.shops > 0 && name.trim().length >= 3 && Boolean(endDay) && senderIds.length > 0;

  async function open() {
    const r = await openOfferAction({ name, audience, endDay, senderIds, dailyTarget: perDay }).catch(() => null);
    if (!r || !r.ok) {
      toast.error(r ? r.error : "No connection. Please try again.");
      throw new Error("not opened");
    }
    toast.success(`Prices are open for ${plural(r.shops, "shop")}.`);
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
                onClick={() => setAudience(a)}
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
            {p.carts > 0 ? `${plural(p.carts, "cart")} waiting, worth ${compactRupees(p.cartValuePaise)}. ` : ""}
            {`Includes ${p.sample.slice(0, 3).join(", ")}${p.shops > 3 ? ` and ${p.shops - 3} more` : ""}.`}
            {p.groupSize > p.shops ? ` One offer covers ${p.shops} shops, so this takes the first ${p.shops} of ${p.groupSize}.` : ""}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">No shop is in this group right now.</p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="offer-name">Offer name</Label>
        <Input id="offer-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} className="h-11 text-base" />
        <p className="text-xs text-muted-foreground">Shops see this name in the WhatsApp message.</p>
      </div>

      <div className="space-y-2">
        <p className="flex justify-between text-sm font-medium">
          Last day <span className="font-normal text-muted-foreground">{endDay ? dayKeyLabel(endDay) : "Pick a day"}</span>
        </p>
        <DayStrip
          label="Last day"
          value={endDay}
          onChange={setEndDay}
          now={at}
          maxDays={OFFER_MAX_DAYS}
          className="-mx-4 px-4 md:mx-0 md:px-0"
        />
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Who sends the messages</p>
        <ChoiceChips
          multiple
          label="Who sends the messages"
          options={staff.map((x) => ({ value: x.adminId, label: x.name }))}
          value={senderIds}
          onToggle={(id) => setSenderIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]))}
        />
        <p className="text-xs text-muted-foreground">
          {senderIds.length > 1
            ? "Everyone gets their own list, so no shop is messaged twice."
            : senderIds.length === 1
              ? "Pick more people to share the list."
              : "Pick at least one person."}
        </p>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Messages per day{senderIds.length > 1 ? ", each" : ""}</p>
        <ChoiceChips
          label="Messages per day"
          options={DAILY_TARGETS.map((n) => ({ value: n, label: String(n) }))}
          value={[perDay]}
          onToggle={setPerDay}
        />
        {ready ? (
          <p className={cn("text-sm", reach < p.shops ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>
            {reach < p.shops
              ? `At ${teamPerDay} a day you reach ${reach} of ${p.shops} shops before prices close. The biggest buyers come first.`
              : `Everyone is messaged in ${plural(daysToMessage(p.shops, teamPerDay), "day")}, biggest buyers first.`}
          </p>
        ) : null}
      </div>

      <ConfirmSheet
        title={`Open prices for ${plural(p.shops, "shop")}?`}
        description={`They can see prices and order until the end of ${endDay ? dayKeyLabel(endDay) : ""}. Prices stay the same; this adds no discount. You can end it early.`}
        confirmLabel="Open prices"
        onConfirm={open}
        trigger={
          <Button disabled={!ready} className="h-12 w-full text-base">
            {p.shops > 0 ? `Open prices for ${plural(p.shops, "shop")}` : "Open prices"}
          </Button>
        }
      />
    </div>
  );
}
