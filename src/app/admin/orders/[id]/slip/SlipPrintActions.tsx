"use client";

import * as React from "react";
import { ArrowLeft, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { CourierSlipSize } from "@/server/services/courier-slip";

/**
 * Buttons above the printable slip (hidden when printing) — and the one-tap
 * print itself: the print dialog opens as soon as the page (logo included)
 * has loaded, so "Print slip" on the order goes straight to the printer.
 */
export function SlipPrintActions({
  backHref,
  orderId,
  size,
}: {
  backHref: string;
  orderId: string;
  size: CourierSlipSize;
}) {
  const printed = React.useRef(false);

  React.useEffect(() => {
    if (printed.current) return;
    printed.current = true;
    let cancelled = false;
    const run = async () => {
      try {
        await document.fonts?.ready;
        await Promise.all(
          Array.from(document.images).map((img) =>
            img.complete ? undefined : new Promise<void>((r) => img.addEventListener("load", () => r(), { once: true })),
          ),
        );
      } catch {
        // Print anyway.
      }
      // One frame so layout is final before the dialog snapshots the page.
      requestAnimationFrame(() => {
        if (!cancelled) window.print();
      });
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  const other = size === "label" ? "A4" : "label";

  return (
    <div className="slip-actions">
      <Button className="min-h-11" onClick={() => window.print()}>
        <Printer className="size-4" aria-hidden /> Print again
      </Button>
      <Button variant="outline" className="min-h-11" render={<a href={`/admin/orders/${orderId}/slip?size=${other}`} />}>
        {other === "A4" ? "Print on A4" : "Print 4×6 label"}
      </Button>
      <Button variant="ghost" className="min-h-11" render={<a href={backHref} />}>
        <ArrowLeft className="size-4" aria-hidden /> Back to order
      </Button>
    </div>
  );
}
