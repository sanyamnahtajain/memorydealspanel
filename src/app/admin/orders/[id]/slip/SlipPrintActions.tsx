"use client";

import * as React from "react";
import { ArrowLeft, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { SLIP_PAPER_LABELS, SLIP_PAPER_SIZES, type SlipPaperSize } from "@/lib/shipping";
import { SLIP_GEOMETRY, pickSlipZoom } from "./slip-geometry";

/**
 * Measure the slip at the paper's printable width (no zoom) and set the zoom
 * that fills the page (`--slip-zoom`, read by the print CSS).
 */
function fitSlipToPage(size: SlipPaperSize) {
  const slip = document.querySelector<HTMLElement>(".slip");
  if (!slip) return;
  const g = SLIP_GEOMETRY[size];
  const probe = slip.cloneNode(true) as HTMLElement;
  probe.style.cssText = "position:absolute;left:-10000px;top:0;visibility:hidden;max-width:none;height:auto;zoom:1;";
  document.body.appendChild(probe);
  const zoom = pickSlipZoom(g, (w) => {
    probe.style.width = `${w}px`;
    return probe.getBoundingClientRect().height;
  });
  probe.remove();
  document.documentElement.style.setProperty("--slip-zoom", String(zoom));
}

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
  size: SlipPaperSize;
}) {
  const printed = React.useRef(false);

  React.useEffect(() => {
    // Any print (auto, Print again, the browser's own menu) fits first.
    const onBefore = () => fitSlipToPage(size);
    window.addEventListener("beforeprint", onBefore);
    return () => window.removeEventListener("beforeprint", onBefore);
  }, [size]);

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
        if (cancelled) return;
        fitSlipToPage(size);
        window.print();
      });
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [size]);

  const others = SLIP_PAPER_SIZES.filter((s) => s !== size);

  return (
    <div className="slip-actions">
      <Button
        className="min-h-11"
        onClick={() => {
          fitSlipToPage(size);
          window.print();
        }}
      >
        <Printer className="size-4" aria-hidden /> Print again
      </Button>
      {others.map((s) => (
        <Button key={s} variant="outline" className="min-h-11" render={<a href={`/admin/orders/${orderId}/slip?size=${s}`} />}>
          {SLIP_PAPER_LABELS[s]}
        </Button>
      ))}
      <Button variant="ghost" className="min-h-11" render={<a href={backHref} />}>
        <ArrowLeft className="size-4" aria-hidden /> Back to order
      </Button>
    </div>
  );
}
