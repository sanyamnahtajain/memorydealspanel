import { EmptyState } from "@/components/common";
import { agoLabel, plural } from "@/lib/access-board";
import type { OfferFeedback } from "@/server/services/access-offer";

/** What shops said on calls: the usual things counted, then every note. */
export function OfferFeedbackList({ feedback, now }: { feedback: OfferFeedback; now: Date }) {
  if (feedback.total === 0) {
    return (
      <EmptyState
        illustration="empty-box"
        title="Nothing noted yet"
        description="Add a note when you log a call. Questions and problems from every shop show up here."
      />
    );
  }
  return (
    <div className="space-y-4">
      {feedback.topics.length > 0 ? (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {feedback.topics.map((t) => (
            <li key={t.label} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <span>{t.label}</span>
              <span className="font-medium tabular-nums">{plural(t.shops, "shop")}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {feedback.notes.map((n) => (
          <li key={n.id} className="px-4 py-3 text-sm [overflow-wrap:anywhere]">
            <p className="font-medium">{n.shop}</p>
            <p>{n.note}</p>
            <p className="mt-0.5 text-xs text-muted-foreground" suppressHydrationWarning>
              {n.by} · {agoLabel(n.at, now)}
            </p>
          </li>
        ))}
      </ul>
      {feedback.total > feedback.notes.length ? (
        <p className="text-sm text-muted-foreground">
          Showing the latest {feedback.notes.length} of {feedback.total} notes.
        </p>
      ) : null}
    </div>
  );
}
