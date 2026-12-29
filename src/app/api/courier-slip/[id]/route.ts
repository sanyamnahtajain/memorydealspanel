import { NextResponse, type NextRequest } from "next/server";

import { resolveViewer } from "@/server/auth/viewer";
import { isAdmin } from "@/server/types/viewer";
import { orderInScope } from "@/server/auth/gateway-scope";
import { objectIdSchema } from "@/lib/schemas/shared";
import { buildCourierSlip, parseCourierSlipSize } from "@/server/services/courier-slip";
import { getShippingSettings } from "@/server/services/store-settings";

/**
 * GET /api/courier-slip/[id]?size=A5|A4|label — the courier slip PDF for one
 * order (src/server/services/courier-slip.ts). ADMIN-ONLY, and a team member
 * limited to one site only gets slips for that site's orders.
 * Opens inline so the browser's print dialog is one tap away.
 */

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const viewer = await resolveViewer();
  if (!isAdmin(viewer)) {
    return NextResponse.json({ ok: false, error: "Admin access required." }, { status: 403 });
  }

  const { id } = await params;
  const parsed = objectIdSchema.safeParse(id);
  if (!parsed.success || !(await orderInScope(viewer, parsed.data))) {
    return NextResponse.json({ ok: false, error: "Order not found." }, { status: 404 });
  }

  // No size in the link → the store's paper (Settings › Courier details).
  const raw = request.nextUrl.searchParams.get("size");
  const size = parseCourierSlipSize(raw, raw ? "label" : (await getShippingSettings()).slipSize);
  try {
    const result = await buildCourierSlip(parsed.data, size);
    if (!result) {
      return NextResponse.json(
        { ok: false, error: "This order has no courier details." },
        { status: 404 },
      );
    }
    return new NextResponse(Buffer.from(result.bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="courier-slip-${result.orderNumber}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("courier-slip failed", err);
    return NextResponse.json(
      { ok: false, error: "Could not make the courier slip. Please try again." },
      { status: 500 },
    );
  }
}
