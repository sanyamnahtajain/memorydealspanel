"use client";

import type { PublicSitePricePlan } from "@/server/services/site-price-import";

type Problem = { rowNumber: number; sku: string; column: string; message: string };

/**
 * What a sheet's "<Site> price" columns will do (preview) or did (report):
 * counts per site, ignored look-alike columns, and every cell that could not
 * be used, with its row and reason.
 */
export function SitePricePanel({
  title,
  perSite,
  unknownColumns,
  problems,
}: {
  title: string;
  perSite: Array<{ siteName: string; set: number; removed: number }>;
  unknownColumns: string[];
  problems: Problem[];
}) {
  if (perSite.length === 0 && unknownColumns.length === 0 && problems.length === 0) return null;
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {perSite.length > 0 ? (
        <ul className="space-y-1 text-sm">
          {perSite.map((s) => (
            <li key={s.siteName} className="tabular-nums">
              <span className="font-medium">{s.siteName}:</span> {s.set} price{s.set === 1 ? "" : "s"} set
              {s.removed > 0 ? ` · ${s.removed} removed` : ""}
            </li>
          ))}
        </ul>
      ) : null}
      {unknownColumns.length > 0 ? (
        <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          Ignored: {unknownColumns.map((c) => `"${c}"`).join(", ")} — no site has that name. A site column must be named like
          &ldquo;Faridabad price&rdquo;.
        </p>
      ) : null}
      {problems.length > 0 ? (
        <div className="space-y-1">
          <p className="text-xs font-medium text-destructive">
            {problems.length} cell{problems.length === 1 ? "" : "s"} not used:
          </p>
          <ul className="max-h-48 divide-y divide-border overflow-auto rounded-md border border-border">
            {problems.map((p, i) => (
              <li key={`${p.rowNumber}-${p.column}-${i}`} className="flex flex-wrap gap-x-3 px-3 py-1.5 text-xs">
                {p.rowNumber > 0 ? <span className="tabular-nums text-muted-foreground">Row {p.rowNumber}</span> : null}
                {p.sku ? <span className="font-medium tabular-nums">{p.sku}</span> : null}
                <span className="text-muted-foreground">{p.message}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

export function siteChangeCount(plan: PublicSitePricePlan | null | undefined): number {
  return (plan?.perSite ?? []).reduce((n, s) => n + s.set + s.removed, 0);
}
