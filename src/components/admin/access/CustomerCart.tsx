"use client";

import * as React from "react";

import { Spinner } from "@/components/ui/spinner";
import { plural, type CartLineInfo } from "@/lib/access-board";
import { formatPaise } from "@/lib/money";
import { cartLinesAction } from "@/server/actions/access-board";

const FIRST = 5;

/** What the shop has in its cart, so whoever calls can talk about the products. */
export function CustomerCart({ customerId }: { customerId: string }) {
  const [lines, setLines] = React.useState<CartLineInfo[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [all, setAll] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    cartLinesAction({ customerId })
      .then((r) => {
        if (!live) return;
        if (r.ok) setLines(r.lines);
        else setFailed(true);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [customerId]);

  const total = lines?.reduce((n, l) => n + (l.problem === "No longer sold" ? 0 : l.valuePaise), 0) ?? 0;
  const shown = all ? lines : lines?.slice(0, FIRST);
  return (
    <section className="space-y-2" aria-labelledby={`cart-${customerId}`}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 id={`cart-${customerId}`} className="text-sm font-semibold">
          Cart
        </h3>
        {lines?.length ? (
          <span className="text-xs text-muted-foreground">
            {plural(lines.length, "product")}, {formatPaise(total)} before discounts
          </span>
        ) : null}
      </div>
      {failed ? (
        <p className="text-xs text-destructive">Couldn&apos;t load the cart.</p>
      ) : !shown ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Spinner className="size-3.5" /> Loading…
        </p>
      ) : shown.length === 0 ? (
        <p className="text-xs text-muted-foreground">The cart is empty.</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border text-xs">
          {shown.map((l) => (
            <li key={l.id} className="flex items-start justify-between gap-3 px-3 py-2">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <span className="font-medium">{l.name}</span>
                {l.variant ? <span className="text-muted-foreground"> · {l.variant}</span> : null}
                {l.problem ? <span className="block text-amber-700 dark:text-amber-300">{l.problem}</span> : null}
              </span>
              <span className="shrink-0 text-right tabular-nums">
                {l.quantity} pcs
                <span className="block text-muted-foreground">{formatPaise(l.valuePaise)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {lines && !all && lines.length > FIRST ? (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="h-9 rounded-md px-2 text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          Show all {lines.length} products
        </button>
      ) : null}
    </section>
  );
}
