"use client";

import * as React from "react";
import { toast } from "sonner";
import { Copy, Download, Printer, Share2, Truck } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  courierLabel,
  SLIP_PAPER_LABELS,
  SLIP_PAPER_SIZES,
  shippingAddressLines,
  shippingAsText,
  type ShippingDetails,
  type SlipPaperSize,
} from "@/lib/shipping";

/**
 * Courier details on the admin order page: where this parcel goes, by which
 * courier, with "Copy" (for courier booking sites / WhatsApp) and the courier
 * slip (4×6 label or on A4).
 *
 * "Print slip" opens the printable slip page in the SAME tab, which opens the
 * print dialog by itself (team, 29 Dec: inside the installed admin app on
 * Android the PDF viewer had no print button). "PDF" downloads the file and
 * "Share" hands it to another app (Android label-printer apps take a shared
 * PDF) where the phone supports sharing files.
 */
const noopSubscribe = () => () => {};

let shareFilesSupport: boolean | null = null;
function browserCanShareFiles(): boolean {
  if (shareFilesSupport !== null) return shareFilesSupport;
  try {
    const probe = new File([new Uint8Array(1)], "slip.pdf", { type: "application/pdf" });
    shareFilesSupport = typeof navigator.canShare === "function" && navigator.canShare({ files: [probe] });
  } catch {
    shareFilesSupport = false;
  }
  return shareFilesSupport;
}

export function OrderShippingCard({
  orderId,
  shipping,
  action,
  slipSize = "A5",
}: {
  orderId: string;
  shipping: ShippingDetails;
  /** e.g. the team's Edit button (OrderShippingEditor). */
  action?: React.ReactNode;
  /** The store's slip paper (Settings › Courier details): what Print slip uses. */
  slipSize?: SlipPaperSize;
}) {
  const otherSizes = SLIP_PAPER_SIZES.filter((s) => s !== slipSize);
  // Sharing files needs the Web Share API with file support (Android Chrome,
  // iOS Safari). Read as an external value so the server render (false) and
  // the first client render match, then it switches on where supported.
  const canShareFiles = React.useSyncExternalStore(noopSubscribe, browserCanShareFiles, () => false);
  const [sharing, setSharing] = React.useState(false);

  async function share() {
    setSharing(true);
    try {
      const res = await fetch(`/api/courier-slip/${orderId}?size=${slipSize}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const file = new File([blob], `courier-slip-${orderId}.pdf`, { type: "application/pdf" });
      await navigator.share({ files: [file], title: "Courier slip" });
    } catch (err) {
      // Closing the share sheet is not an error.
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        toast.error("Could not share the slip. Use Print slip or PDF instead.");
      }
    } finally {
      setSharing(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(shippingAsText(shipping));
      toast.success("Address copied.");
    } catch {
      toast.error("Could not copy. Select the text and copy it instead.");
    }
  }

  return (
    <section className="rounded-xl border bg-card p-4 shadow-xs" aria-labelledby="ship-card-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary">
            <Truck className="size-4" aria-hidden />
          </span>
          <div>
            <h2 id="ship-card-title" className="text-sm font-semibold">
              Delivery details
            </h2>
            <p className="text-xs text-muted-foreground">Courier: {courierLabel(shipping)}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {action}
          <Button variant="outline" size="sm" onClick={copy}>
            <Copy className="size-4" /> Copy
          </Button>
          <Button
            size="sm"
            className="min-h-11 sm:min-h-8"
            render={<a href={`/admin/orders/${orderId}/slip?size=${slipSize}`} target="_self" />}
          >
            <Printer className="size-4" /> Print slip
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="min-h-11 sm:min-h-8"
            render={<a href={`/api/courier-slip/${orderId}?size=${slipSize}`} download={`courier-slip-${orderId}.pdf`} />}
          >
            <Download className="size-4" /> PDF
          </Button>
          {canShareFiles ? (
            <Button variant="outline" size="sm" className="min-h-11 sm:min-h-8" onClick={share} disabled={sharing}>
              <Share2 className="size-4" /> {sharing ? "Preparing…" : "Share"}
            </Button>
          ) : null}
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Prints on {SLIP_PAPER_LABELS[slipSize]}. Other paper:{" "}
        {otherSizes.map((s, i) => (
          <React.Fragment key={s}>
            {i > 0 ? " · " : null}
            <a className="font-medium text-primary underline-offset-4 hover:underline" href={`/admin/orders/${orderId}/slip?size=${s}`}>
              {SLIP_PAPER_LABELS[s]}
            </a>
          </React.Fragment>
        ))}
      </p>
      <div className="mt-3 grid gap-1 text-sm sm:grid-cols-2 sm:gap-x-6">
        <div className="min-w-0">
          <p className="font-medium">{shipping.shopName}</p>
          <p className="text-muted-foreground">{shipping.customerName}</p>
          {shippingAddressLines(shipping).map((l) => (
            <p key={l} className="break-words">
              {l}
            </p>
          ))}
        </div>
        <div className="mt-2 space-y-0.5 sm:mt-0">
          <p>
            Mobile:{" "}
            <a className="font-medium text-primary underline-offset-4 hover:underline" href={`tel:${shipping.mobile}`}>
              {shipping.mobile}
            </a>
          </p>
          {shipping.altMobile ? (
            <p>
              Alternate:{" "}
              <a className="text-primary underline-offset-4 hover:underline" href={`tel:${shipping.altMobile}`}>
                {shipping.altMobile}
              </a>
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
