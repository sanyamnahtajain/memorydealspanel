import * as React from "react";
import {
  AlertTriangle,
  CalendarClock,
  CircleCheck,
  IndianRupee,
  Info,
  KeyRound,
  OctagonAlert,
  ShoppingBag,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { myHistoryNote, type MyHistory, type NoteTone } from "@/lib/my-history";

/**
 * The customer's own history with the shop (owner request): how many orders,
 * when the last one was, how many times they asked for prices — and one plain
 * note that says what it means for them ("You have not ordered in the last
 * 60 days").
 *
 * Shown on the account page and inside the "ask again" dialog, so a shop
 * sees the same facts the owner decides on before it asks.
 *
 * No hooks: renders on the server (account page) and in client dialogs.
 */

const dateFmt = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});

const NOTE_STYLE: Record<NoteTone, { box: string; icon: React.ComponentType<{ className?: string }>; iconClass: string }> = {
  success: { box: "border-success/30 bg-success/10", icon: CircleCheck, iconClass: "text-success" },
  info: { box: "border-primary/25 bg-primary/5", icon: Info, iconClass: "text-primary" },
  warning: {
    box: "border-warning/40 bg-warning/10",
    icon: AlertTriangle,
    iconClass: "text-amber-700 dark:text-amber-300",
  },
  danger: { box: "border-destructive/30 bg-destructive/10", icon: OctagonAlert, iconClass: "text-destructive" },
};

export function MyHistoryCard({
  history,
  compact = false,
  className,
  now,
}: {
  history: MyHistory;
  /** Dialog version: tighter, no heading. */
  compact?: boolean;
  className?: string;
  /** Clock for tests. */
  now?: Date;
}) {
  const h = history;
  const note = myHistoryNote(h, now);
  const tiles: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; tone?: string }[] = [
    {
      icon: ShoppingBag,
      label: "Orders",
      value: String(h.ordersTotal),
      tone: h.ordersTotal > 0 ? "bg-success text-white" : "bg-muted text-muted-foreground",
    },
    {
      icon: CalendarClock,
      label: "Last order",
      value: h.lastOrderAt ? dateFmt.format(new Date(h.lastOrderAt)) : "None yet",
    },
    {
      icon: KeyRound,
      label: "Asked for prices",
      value: `${h.requestsTotal} ${h.requestsTotal === 1 ? "time" : "times"}`,
    },
  ];
  if (h.spentLabel) {
    tiles.push({ icon: IndianRupee, label: "Total bought", value: h.spentLabel, tone: "bg-success/15 text-success" });
  }

  return (
    <section
      aria-label="Your history with the shop"
      className={cn("space-y-3", !compact && "rounded-xl border border-border bg-background p-4", className)}
    >
      {!compact ? <h2 className="text-sm font-semibold text-foreground">Your history with us</h2> : null}
      <dl className={cn("grid gap-2", tiles.length === 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3")}>
        {tiles.map((t) => {
          const Icon = t.icon;
          return (
            <div key={t.label} className="flex min-w-0 flex-col items-start gap-1 rounded-lg border border-border/70 bg-card p-2.5 text-left">
              <span className={cn("grid size-7 place-items-center rounded-full", t.tone ?? "bg-muted text-foreground")}>
                <Icon className="size-3.5" aria-hidden />
              </span>
              <dt className="text-[11px] leading-tight text-muted-foreground">{t.label}</dt>
              <dd className="text-sm leading-tight font-semibold text-foreground tabular-nums">{t.value}</dd>
            </div>
          );
        })}
      </dl>
      {note ? <Note tone={note.tone} title={note.title} body={note.body} /> : null}
    </section>
  );
}

function Note({ tone, title, body }: { tone: NoteTone; title: string; body: string }) {
  const s = NOTE_STYLE[tone];
  const Icon = s.icon;
  return (
    <div role={tone === "danger" || tone === "warning" ? "alert" : "status"} className={cn("flex gap-2.5 rounded-lg border p-3 text-left", s.box)}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", s.iconClass)} aria-hidden />
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}
