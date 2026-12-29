"use client";

import * as React from "react";
import { toast } from "sonner";
import { Copy, Printer, Truck } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  courierLabel,
  shippingAddressLines,
  shippingAsText,
  type ShippingDetails,
} from "@/lib/shipping";

/**
 * Courier details on the admin order page: where this parcel goes, by which
 * courier, with "Copy" (for courier booking sites / WhatsApp) and the printable
 * courier slip (4×6 label or on A4).
 */
export function OrderShippingCard({
  orderId,
  shipping,
  action,
}: {
  orderId: string;
  shipping: ShippingDetails;
  /** e.g. the team's Edit button (OrderShippingEditor). */
  action?: React.ReactNode;
}) {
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
          <Button variant="outline" size="sm" render={<a href={`/api/courier-slip/${orderId}?size=label`} target="_blank" rel="noopener" />}>
            <Printer className="size-4" /> Courier slip
          </Button>
          <Button variant="ghost" size="sm" render={<a href={`/api/courier-slip/${orderId}?size=A4`} target="_blank" rel="noopener" />}>
            On A4
          </Button>
        </div>
      </div>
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
