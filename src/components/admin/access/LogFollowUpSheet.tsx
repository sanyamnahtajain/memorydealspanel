"use client";

import * as React from "react";
import { Phone } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/components/common";
import { DayStrip, dayKeyLabel, istDateKey } from "@/components/common/DayStrip";
import { MAX_NEXT_DAYS } from "@/lib/access-board-input";
import {
  CALL_OUTCOMES,
  NEXT_DATE_DEFAULT_DAYS,
  OUTCOME_LABEL,
  followUpLine,
  type FollowUpOutcomeKey,
  type FollowUpSummary,
} from "@/lib/access-board";
import { normaliseWhatsAppNumber } from "@/lib/whatsapp-link";
import { followUpHistoryAction, logFollowUpAction } from "@/server/actions/access-board";

/**
 * "Log call" — after phoning a shop, record what happened in two taps:
 * outcome, an optional call-back date (pre-filled for "Call back later" /
 * "No answer"), an optional note. The shop's history sits underneath so
 * whoever calls next sees what was said before.
 *
 * Shared: Shop access opens it per row, and the customer profile
 * (Customers, Requests) opens it from its Follow-ups section.
 */

/** The shop a follow-up is logged for — all the sheet needs to know. */
export interface FollowUpTarget {
  customerId: string;
  businessName: string;
  contactName?: string | null;
  city?: string | null;
  /** Any stored format; shown with a Call button when it is a full number. */
  phone?: string | null;
}

/** One-tap notes for what shops usually say on the phone. */
const QUICK_NOTES = [
  "Will order this week",
  "Wants the new stock list",
  "Price is high",
  "Shop busy, call later",
  "Has stock already",
] as const;

/** Add a quick note to the text (". "-separated), or take it out again. */
export function toggleQuickNote(text: string, quick: string): string {
  const parts = text.split(/\.\s*/).map((p) => p.trim()).filter(Boolean);
  const next = parts.includes(quick) ? parts.filter((p) => p !== quick) : [...parts, quick];
  return next.join(". ").slice(0, 500);
}

export function LogFollowUpSheet({
  formKey,
  entry,
  open,
  onOpenChange,
  onLogged,
}: {
  /** Changes on every opening, so the form starts empty each time. */
  formKey: number;
  entry: FollowUpTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLogged: (customerId: string, followUp: FollowUpSummary) => void;
}) {
  const isMobile = useIsMobile();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        className={cn("flex flex-col gap-0 p-0", isMobile ? "max-h-[92dvh] rounded-t-2xl" : "w-full sm:max-w-md")}
      >
        {entry ? (
          <FollowUpForm
            key={`${entry.customerId}:${formKey}`}
            entry={entry}
            onDone={(f) => {
              onLogged(entry.customerId, f);
              onOpenChange(false);
            }}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function FollowUpForm({ entry, onDone }: { entry: FollowUpTarget; onDone: (f: FollowUpSummary) => void }) {
  const [now] = React.useState(() => new Date());
  const [outcome, setOutcome] = React.useState<FollowUpOutcomeKey | null>(null);
  const [nextDate, setNextDate] = React.useState("");
  const [note, setNote] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  function pick(o: FollowUpOutcomeKey) {
    setOutcome(o);
    const days = NEXT_DATE_DEFAULT_DAYS[o];
    setNextDate(days != null ? istDateKey(now, days) : "");
  }

  const needsDate = outcome === "CALL_BACK";
  const canSave = Boolean(outcome && (!needsDate || nextDate) && !saving);

  async function save() {
    if (!outcome || !canSave) return;
    setSaving(true);
    try {
      const r = await logFollowUpAction({
        customerId: entry.customerId,
        channel: "CALL",
        outcome,
        note: note.trim() || null,
        nextDate: nextDate || null,
      });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(`Call logged for ${entry.businessName}.`);
      onDone(r.followUp);
    } catch {
      toast.error("No connection. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const tel = telLink(entry.phone);

  return (
    <>
      <SheetHeader className="border-b border-border px-5 pt-5 pb-4">
        <SheetTitle className="pr-8 [overflow-wrap:anywhere]">{entry.businessName}</SheetTitle>
        <SheetDescription>
          {[entry.contactName, entry.city].filter(Boolean).join(" · ") || "Record what happened on the call."}
        </SheetDescription>
        {tel ? (
          <a
            href={tel}
            className="mt-2 inline-flex h-10 w-fit items-center gap-2 rounded-lg border border-border px-3.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Phone aria-hidden className="size-4" />
            Call {entry.phone}
          </a>
        ) : (
          <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">No phone number on file.</p>
        )}
      </SheetHeader>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">What happened?</legend>
          <div role="radiogroup" aria-label="Call outcome" className="grid grid-cols-2 gap-2">
            {CALL_OUTCOMES.map((o) => (
              <button
                key={o}
                type="button"
                role="radio"
                aria-checked={outcome === o}
                onClick={() => pick(o)}
                className={cn(
                  "h-11 rounded-lg border px-3 text-left text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                  outcome === o ? "border-primary bg-primary/10 text-foreground" : "border-border hover:bg-muted",
                )}
              >
                {OUTCOME_LABEL[o]}
              </button>
            ))}
          </div>
        </fieldset>

        {outcome ? (
          <div>
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <span id="follow-up-next" className="text-sm font-medium">
                {needsDate ? "Call back on" : "Next contact (optional)"}
              </span>
              {nextDate ? (
                <span className="text-xs text-muted-foreground">{dayKeyLabel(nextDate)}</span>
              ) : null}
            </div>
            <DayStrip
              label={needsDate ? "Call back on" : "Next contact"}
              value={nextDate}
              onChange={setNextDate}
              now={now}
              maxDays={MAX_NEXT_DAYS}
              className="-mx-5 px-5"
            />
            <span className="mt-1 block text-xs text-muted-foreground">
              {nextDate
                ? "The shop shows up under “Follow-ups due” on this day."
                : needsDate
                  ? "Pick the day to call back."
                  : "No date: the shop won't come back in “Follow-ups due”."}
            </span>
          </div>
        ) : null}

        <div>
          <label htmlFor="follow-up-note" className="mb-1.5 block text-sm font-medium">
            Note (optional)
          </label>
          <div className="-mx-5 mb-2 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {QUICK_NOTES.map((q) => {
              const used = note.includes(q);
              return (
                <button
                  key={q}
                  type="button"
                  aria-pressed={used}
                  onClick={() => setNote((n) => toggleQuickNote(n, q))}
                  className={cn(
                    "h-9 shrink-0 rounded-full border px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                    used ? "border-primary bg-primary/10 text-foreground" : "border-border bg-background text-muted-foreground hover:bg-muted",
                  )}
                >
                  {q}
                </button>
              );
            })}
          </div>
          <textarea
            id="follow-up-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={2}
            placeholder="Tap a quick note above, or type"
            className="w-full resize-none rounded-lg border border-input bg-background px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 md:text-sm"
          />
          {note.length > 400 ? (
            <span className="mt-1 block text-right text-xs text-muted-foreground tabular-nums">{note.length}/500</span>
          ) : null}
        </div>

        <section aria-label="Follow-up history">
          <h3 className="mb-2 text-sm font-medium">History</h3>
          <FollowUpHistory customerId={entry.customerId} />
        </section>
      </div>

      <div className="border-t border-border px-5 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
        <Button onClick={save} disabled={!canSave} aria-busy={saving || undefined} className="h-11 w-full text-[15px]">
          {saving ? <Spinner className="size-4" /> : null}
          Save
        </Button>
      </div>
    </>
  );
}

/** `tel:` link for a stored phone, or null when it isn't a full number. */
export function telLink(phone: string | null | undefined): string | null {
  const digits = phone ? normaliseWhatsAppNumber(phone) : "";
  return digits.length >= 10 ? `tel:+${digits}` : null;
}

/**
 * A shop's follow-up history, newest first (loads on mount; bump `reloadKey`
 * to re-read after logging). Used by the Log call sheet and the customer
 * profile.
 */
export function FollowUpHistory({
  customerId,
  reloadKey = 0,
  emptyText = "No follow-ups yet.",
}: {
  customerId: string;
  reloadKey?: number;
  emptyText?: string;
}) {
  const [now] = React.useState(() => new Date());
  const [history, setHistory] = React.useState<FollowUpSummary[] | null>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    followUpHistoryAction({ customerId })
      .then((r) => {
        if (!live) return;
        if (r.ok) {
          setHistory(r.history);
          setFailed(false);
        } else setFailed(true);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [customerId, reloadKey]);

  if (failed) return <p className="text-xs text-destructive">Couldn&apos;t load the history.</p>;
  if (history === null) {
    return (
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Spinner className="size-3.5" /> Loading…
      </p>
    );
  }
  if (history.length === 0) return <p className="text-xs text-muted-foreground">{emptyText}</p>;
  return (
    <ol className="space-y-2">
      {history.map((h, i) => (
        <li key={`${h.at}-${i}`} className="rounded-lg bg-muted/50 px-3 py-2 text-xs">
          <p className="font-medium text-foreground">{followUpLine(h, now)}</p>
          {h.note ? <p className="mt-0.5 whitespace-pre-line text-muted-foreground [overflow-wrap:anywhere]">{h.note}</p> : null}
        </li>
      ))}
    </ol>
  );
}
