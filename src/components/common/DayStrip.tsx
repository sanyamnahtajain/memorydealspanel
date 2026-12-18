"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * DayStrip — pick a day with one thumb tap: a sideways row of big day chips
 * ("Today", "Tomorrow", "Sat 20 Dec" …) instead of the phone's native date
 * box, which is fiddly and looks different on every phone. "More days" adds
 * another fortnight, up to `maxDays`.
 *
 * Works in INDIA calendar days (IST) whatever the device clock zone is, and
 * speaks "YYYY-MM-DD" — the same string a date input would give — so it can
 * replace one without touching the server.
 *
 * Reusable anywhere the team picks a near date: call-backs, delivery dates,
 * scheme end dates.
 */

const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const DAY_MS = 86_400_000;
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** IST calendar date "YYYY-MM-DD", `days` after the IST day `now` falls on. */
export function istDateKey(now: Date, days = 0): string {
  const istMidnight = Math.floor((now.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS;
  return new Date(istMidnight + days * DAY_MS).toISOString().slice(0, 10);
}

/** "Sat 20 Dec" for a "YYYY-MM-DD" key (calendar maths only, no time zone). */
export function dayKeyLabel(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAY[wd]} ${d} ${MONTH[m - 1]}`;
}

export interface DayStripProps {
  /** Selected day "YYYY-MM-DD", or "" for none. */
  value: string;
  onChange: (value: string) => void;
  /** Reference "now" (pass a stable value, e.g. captured once in state). */
  now: Date;
  /** First selectable day, as days from today (0 = today). */
  minDays?: number;
  /** Last selectable day, as days from today. */
  maxDays?: number;
  /** Days shown before "More days". */
  initialDays?: number;
  /** Accessible name of the group. */
  label: string;
  className?: string;
}

export function DayStrip({
  value,
  onChange,
  now,
  minDays = 0,
  maxDays = 90,
  initialDays = 14,
  label,
  className,
}: DayStripProps) {
  // Show enough days to include the current value, so it is never hidden.
  const valueOffset = React.useMemo(() => {
    if (!value) return -1;
    for (let i = minDays; i <= maxDays; i++) if (istDateKey(now, i) === value) return i;
    return -1;
  }, [value, now, minDays, maxDays]);
  const [shown, setShown] = React.useState(() => Math.max(initialDays, valueOffset + 1));
  const visible = Math.min(maxDays, Math.max(shown, valueOffset + 1) + minDays - 1);

  const rowRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const row = rowRef.current;
    const chip = row?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (row && chip) {
      row.scrollTo?.({ left: Math.max(0, chip.offsetLeft - row.clientWidth / 2 + chip.clientWidth / 2), behavior: "smooth" });
    }
  }, [value]);

  const days: { key: string; top: string; day: number; month: string }[] = [];
  for (let i = minDays; i <= visible; i++) {
    const key = istDateKey(now, i);
    const [y, m, d] = key.split("-").map(Number);
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    days.push({
      key,
      top: i === 0 ? "Today" : i === 1 ? "Tmrw" : WEEKDAY[wd],
      day: d,
      month: MONTH[m - 1],
    });
  }

  return (
    <div
      ref={rowRef}
      role="radiogroup"
      aria-label={label}
      className={cn(
        "flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      {days.map((d, i) => {
        const on = d.key === value;
        const weekend = d.top === "Sun";
        return (
          <button
            key={d.key}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={i + minDays <= 1 ? `${d.top === "Tmrw" ? "Tomorrow" : "Today"}, ${dayKeyLabel(d.key)}` : dayKeyLabel(d.key)}
            onClick={() => onChange(on ? "" : d.key)}
            className={cn(
              "flex h-16 w-14 shrink-0 flex-col items-center justify-center rounded-xl border text-center outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
              on
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background hover:bg-muted active:bg-muted",
            )}
          >
            <span
              className={cn(
                "text-[11px] font-medium",
                on ? "text-primary-foreground/85" : weekend ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {d.top}
            </span>
            <span className="text-lg leading-tight font-semibold tabular-nums">{d.day}</span>
            <span className={cn("text-[10px]", on ? "text-primary-foreground/80" : "text-muted-foreground")}>{d.month}</span>
          </button>
        );
      })}
      {visible < maxDays ? (
        <button
          type="button"
          onClick={() => setShown((n) => Math.min(maxDays - minDays + 1, n + 14))}
          className="flex h-16 w-20 shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-border px-2 text-xs font-medium text-muted-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          More days
        </button>
      ) : null}
    </div>
  );
}
