import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { requireAdminPage } from "@/server/auth/require-admin-page";
import { orderInScope } from "@/server/auth/gateway-scope";
import { objectIdSchema } from "@/lib/schemas/shared";
import { APP_NAME } from "@/lib/constants";
import { PRINT_LOGO_PNG_BASE64 } from "@/server/assets/print-logo";
import {
  courierSlipFields,
  loadCourierSlipData,
  parseCourierSlipSize,
  type SlipFieldStyle,
} from "@/server/services/courier-slip";
import { getShippingSettings } from "@/server/services/store-settings";
import { SlipPrintActions } from "./SlipPrintActions";
import { SLIP_GEOMETRY } from "./slip-geometry";

/**
 * Printable courier slip — /admin/orders/[id]/slip?size=A5|A4|label (no size:
 * the store's paper from Settings › Courier details, A5 by default).
 *
 * Team, 29 Dec (Neeraj's video): in the installed admin app on Android the
 * slip PDF opened in a viewer with NO print option (back → ⋮ → Open in Chrome
 * → print). This page is the slip as plain HTML with print CSS, and it opens
 * the phone's print dialog by itself: one tap from the order to the printer.
 * Same data and field rules as the PDF (courierSlipFields), same access rule
 * as /api/courier-slip (any admin, scoped admins only for their site).
 * No app chrome: admin pages bring their own shell and this one doesn't.
 */

export const metadata: Metadata = {
  title: "Courier slip",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const FIELD_CLASS: Record<SlipFieldStyle, string> = {
  shop: "slip-shop",
  body: "slip-body",
  small: "slip-small",
  pin: "slip-pin",
  mobile: "slip-mobile",
};

export default async function CourierSlipPrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ size?: string }>;
}) {
  const viewer = await requireAdminPage();
  const { id } = await params;
  const parsed = objectIdSchema.safeParse(id);
  if (!parsed.success || !(await orderInScope(viewer, parsed.data))) notFound();

  const [{ size: rawSize }, data, settings] = await Promise.all([
    searchParams,
    loadCourierSlipData(parsed.data),
    getShippingSettings(),
  ]);
  const size = parseCourierSlipSize(rawSize, settings.slipSize);
  const backHref = `/admin/orders/${parsed.data}`;

  if (!data) {
    return (
      <main className="mx-auto max-w-md p-6 text-sm">
        <h1 className="text-lg font-semibold">No courier details</h1>
        <p className="mt-2 text-muted-foreground">
          This order has no delivery address yet. Add it on the order page, then print the slip.
        </p>
        <a className="mt-4 inline-flex min-h-11 items-center rounded-lg border px-4 font-medium" href={backHref}>
          Back to order
        </a>
      </main>
    );
  }

  const f = courierSlipFields(data);
  const g = SLIP_GEOMETRY[size];

  return (
    <main className="slip-page">
      <style>{`
        @page { size: ${g.page}; margin: ${g.margin}; }
        .slip-page { min-height: 100dvh; background: #f3f3f3; padding: 16px 12px 32px; color: #000; }
        .slip {
          box-sizing: border-box; margin: 0 auto; background: #fff; color: #000;
          border: 1.5px solid #000; width: 100%; max-width: ${g.contentW}px;
          display: flex; flex-direction: column;
          font-family: Helvetica, Arial, sans-serif; line-height: 1.25;
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
        }
        .slip-band { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-bottom: 2px solid #000; }
        .slip-band img { height: 22px; width: auto; }
        .slip-band .name { font-weight: 700; font-size: 11px; letter-spacing: .02em; }
        .slip-band .site { margin-left: auto; font-weight: 700; font-size: 12px; }
        .slip-sec { padding: 8px 10px; border-bottom: 1px solid #000; }
        .slip-sec:last-child { border-bottom: 0; }
        .slip-to { flex: 1 0 auto; }
        .slip-cap { font-size: 10px; font-weight: 700; color: #444; margin-bottom: 4px; text-transform: uppercase; letter-spacing: .04em; }
        .slip-order { font-weight: 700; font-size: 14px; }
        .slip-meta { font-size: 11px; color: #333; margin-top: 2px; }
        .slip-row { overflow-wrap: anywhere; margin: 1px 0; }
        .slip-row b { font-weight: 600; }
        .slip-shop { font-size: 16px; font-weight: 700; }
        .slip-body { font-size: 13px; }
        .slip-small { font-size: 12px; }
        .slip-pin { font-size: 20px; font-weight: 700; margin: 4px 0; }
        .slip-mobile { font-size: 14px; font-weight: 700; }
        .slip-courier { display: flex; gap: 12px; align-items: baseline; }
        .slip-courier .v { font-size: 16px; font-weight: 700; overflow-wrap: anywhere; }
        .slip-note { font-size: 12px; overflow-wrap: anywhere; white-space: pre-wrap; }
        .slip-from .n { font-weight: 700; font-size: 14px; text-transform: uppercase; }
        .slip-from .a { font-size: 11px; overflow-wrap: anywhere; }
        .slip-from .p { font-weight: 700; font-size: 13px; }
        .slip-handled { font-size: 10px; color: #444; margin-top: 4px; }
        .slip-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin: 0 auto 14px; max-width: 5.5in; }
        .slip-hint { text-align: center; font-size: 12px; color: #555; margin: 10px auto 0; max-width: 5.5in; }
        @media print {
          html, body { background: #fff !important; }
          body * { visibility: hidden !important; }
          .slip, .slip * { visibility: visible !important; }
          .slip-page { padding: 0; background: #fff; min-height: 0; }
          /* --slip-zoom is measured just before printing (SlipPrintActions) so
             the slip fills the sheet: bigger for a short address, smaller for
             a long one, never onto a second page. */
          .slip {
            position: absolute; left: 0; top: 0; margin: 0; max-width: none;
            zoom: var(--slip-zoom, 1);
            width: calc(${g.contentW}px / var(--slip-zoom, 1));
            ${g.fill ? `height: calc(${g.contentH}px / var(--slip-zoom, 1));` : ""}
          }
          .slip-actions, .slip-hint { display: none !important; }
        }
      `}</style>

      <SlipPrintActions backHref={backHref} orderId={parsed.data} size={size} />

      <article className="slip" aria-label={`Courier slip for order ${f.orderNumber}`}>
        <header className="slip-band">
          {/* eslint-disable-next-line @next/next/no-img-element -- inline data URL, printed as-is */}
          <img src={`data:image/png;base64,${PRINT_LOGO_PNG_BASE64}`} alt="TMD" />
          <span className="name">{APP_NAME.toUpperCase()}</span>
          {f.siteName ? <span className="site">{f.siteName.toUpperCase()}</span> : null}
        </header>

        <section className="slip-sec">
          <div className="slip-order">ORDER #{f.orderNumber}</div>
          <div className="slip-meta">{f.meta}</div>
        </section>

        <section className="slip-sec slip-to">
          <div className="slip-cap">{f.toTitle}</div>
          {f.to.map((field) => (
            <div key={field.label} className={`slip-row ${FIELD_CLASS[field.style]}`}>
              <b>{field.label}:</b> {field.value}
            </div>
          ))}
        </section>

        <section className="slip-sec slip-courier">
          <div className="slip-cap" style={{ marginBottom: 0 }}>Courier</div>
          <div className="v">{f.courier}</div>
        </section>

        {f.note ? (
          <section className="slip-sec">
            <div className="slip-cap">Note</div>
            <div className="slip-note">{f.note}</div>
          </section>
        ) : null}

        {f.from || f.handledBy ? (
          <section className="slip-sec slip-from">
            {f.from ? (
              <>
                <div className="slip-cap">From</div>
                {f.from.name ? <div className="n">{f.from.name}</div> : null}
                {f.from.address ? <div className="a">{f.from.address}</div> : null}
                {f.from.phone ? <div className="p">{f.from.phone}</div> : null}
              </>
            ) : null}
            {f.handledBy ? <div className="slip-handled">Handled by: {f.handledBy}</div> : null}
          </section>
        ) : null}
      </article>

      <p className="slip-hint">
        {g.hint} If the print window did not open, tap Print again.
      </p>
    </main>
  );
}
