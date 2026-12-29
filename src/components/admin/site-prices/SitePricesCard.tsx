"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { DownloadIcon, Loader2Icon, TablePropertiesIcon, UploadIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { downloadSitePriceSheetAction } from "@/server/actions/site-prices";
import { downloadBase64File, XLSX_MIME } from "./download";

/**
 * Settings › Sites › <site> › Prices: how many active products already have a
 * hand-set price on this site, a link to the ones still missing, and the
 * Excel worklist to fill and upload back.
 */
export function SitePricesCard({
  gatewayId,
  siteName,
  coverage,
}: {
  gatewayId: string;
  siteName: string;
  coverage: { total: number; priced: number; missing: number } | null;
}) {
  const [onlyMissing, setOnlyMissing] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const pct = coverage && coverage.total > 0 ? Math.round((coverage.priced / coverage.total) * 100) : 0;

  async function download() {
    setBusy(true);
    try {
      const res = await downloadSitePriceSheetAction(gatewayId, onlyMissing);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (res.rows === 0) {
        toast.success(onlyMissing ? `Every product already has a ${siteName} price.` : "No active products to list.");
        return;
      }
      downloadBase64File(res.base64, res.filename, XLSX_MIME);
      toast.success(`Downloaded ${res.rows} row${res.rows === 1 ? "" : "s"}.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <div>
        <h2 className="font-heading text-base font-semibold">Prices</h2>
        <p className="text-sm text-muted-foreground">
          Hand-set {siteName} prices, one per product (or per variant). Products without one use the rules above.
        </p>
      </div>

      {coverage ? (
        <div className="space-y-2">
          <p className="text-sm tabular-nums">
            <span className="font-semibold">{siteName} price set:</span> {coverage.priced} of {coverage.total} active products
            {" · "}
            <span className={coverage.missing > 0 ? "font-semibold text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400"}>
              missing: {coverage.missing}
            </span>
          </p>
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${pct}% priced`}>
            <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-muted-foreground">A product with variants counts as priced only when every active variant has a price.</p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Counts are not available right now. Refresh the page to try again.</p>
      )}

      <div className="flex flex-wrap gap-2">
        {coverage && coverage.missing > 0 ? (
          <Button variant="outline" render={<Link href={`/admin/products?siteMissing=${gatewayId}`} />}>
            Show the {coverage.missing} missing
          </Button>
        ) : null}
        <Button variant="outline" render={<Link href={`/admin/products/grid?siteMissing=${gatewayId}`} />}>
          <TablePropertiesIcon aria-hidden />
          Edit in Bulk edit
        </Button>
      </div>

      <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={download} disabled={busy}>
            {busy ? <Loader2Icon className="animate-spin" aria-hidden /> : <DownloadIcon aria-hidden />}
            Download Excel for {siteName} prices
          </Button>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={onlyMissing} onCheckedChange={(v) => setOnlyMissing(Boolean(v))} />
            {onlyMissing ? "Only products without a price" : "All products"}
          </label>
        </div>
        <ol className="list-decimal space-y-0.5 pl-5 text-xs text-muted-foreground">
          <li>Download the sheet and fill the &ldquo;{siteName} price&rdquo; column in rupees (round figures).</li>
          <li>Leave a cell empty to keep it as it is; type - to remove a price. Do not change the SKU.</li>
          <li>
            Upload it on{" "}
            <Link href="/admin/import" className="font-medium text-primary hover:underline">
              <UploadIcon className="mr-0.5 inline size-3" aria-hidden />
              Import
            </Link>{" "}
            and press Save site prices. Only the prices change.
          </li>
        </ol>
      </div>
    </section>
  );
}
