import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inflateSync } from "node:zlib";

import { prisma } from "@/server/db";
import { buildCourierSlip } from "./courier-slip";
import { buildOrderPdf } from "./order-pdf";

/** PDF text (same approach as order-pdf-e2e.test.ts). */
function pdfText(bytes: Uint8Array): string {
  const buf = Buffer.from(bytes);
  const raw = buf.toString("latin1");
  let inflated = "";
  const re = /\/Length\s+(\d+)[^>]*>>\s*stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const start = m.index + m[0].length;
    try {
      inflated += "\n" + inflateSync(buf.subarray(start, start + Number(m[1]))).toString("latin1");
    } catch {
      /* not a flate stream */
    }
  }
  let decoded = "";
  for (const src of [raw, inflated]) {
    for (const hm of src.matchAll(/<([0-9A-Fa-f\s]{2,})>/g)) {
      const hex = hm[1].replace(/\s+/g, "");
      if (hex.length % 2 === 0) decoded += "\n" + Buffer.from(hex, "hex").toString("latin1");
    }
  }
  return decoded;
}

const SHIP = {
  shopName: "QA Slip Shop",
  customerName: "QA Receiver",
  address: "Shop 9, QA Market",
  landmark: "Near QA Tower",
  city: "Faridabad",
  state: "Haryana",
  pin: "121007",
  mobile: "9811112222",
  altMobile: "",
  courier: "DTDC",
  courierOther: "",
};

const created: string[] = [];
let customerId = "";
let original: { gstNumber: string | null; shippingDetails: unknown; handledByAdminId: string | null } | null = null;
let gateway: { id: string; name: string } | null = null;
let admin: { id: string; name: string } | null = null;

beforeAll(async () => {
  const c = await prisma.customer.findFirst({
    where: { status: "APPROVED" },
    select: { id: true, gstNumber: true, shippingDetails: true, handledByAdminId: true },
  });
  customerId = c!.id;
  original = { gstNumber: c!.gstNumber, shippingDetails: c!.shippingDetails, handledByAdminId: c!.handledByAdminId };
  gateway = await prisma.gateway.findFirst({ select: { id: true, name: true } });
  admin = await prisma.admin.findFirst({ select: { id: true, name: true } });
  await prisma.customer.update({
    where: { id: customerId },
    data: { gstNumber: "06AABCU9603R1ZX", shippingDetails: { ...SHIP, shopName: "QA Saved Shop" }, handledByAdminId: admin?.id ?? null },
  });
});

afterAll(async () => {
  if (created.length) await prisma.order.deleteMany({ where: { id: { in: created } } });
  if (original) {
    await prisma.customer.update({
      where: { id: customerId },
      data: { gstNumber: original.gstNumber, handledByAdminId: original.handledByAdminId },
    });
    if (original.shippingDetails == null) {
      await prisma.$runCommandRaw({ update: "Customer", updates: [{ q: { _id: { $oid: customerId } }, u: { $unset: { shippingDetails: "" } } }] });
    } else {
      await prisma.customer.update({ where: { id: customerId }, data: { shippingDetails: original.shippingDetails as never } });
    }
  }
});

async function order(extra: Record<string, unknown>) {
  const o = await prisma.order.create({
    data: {
      orderNumber: `QA-SLIP-${Date.now()}-${created.length}`,
      customerId,
      itemCount: 12,
      subtotalPaise: 100_000,
      items: [
        { productId: "x", name: "QA Charger", sku: "QA-CHG-1", quantity: 10, unitPricePaise: 9_000, lineTotalPaise: 90_000 },
        { productId: "y", name: "QA Cable", sku: "QA-CBL-1", quantity: 2, unitPricePaise: 5_000, lineTotalPaise: 10_000 },
      ],
      note: "Call before dispatch",
      placedAt: new Date(),
      ...extra,
    },
  });
  created.push(o.id);
  return o;
}

describe("courier slip + order PDF from the database (owner, 29 Dec)", () => {
  it("slip: this order's address, counts, GSTIN, site, note and the handling team member", async () => {
    const o = await order({ shippingDetails: SHIP, ...(gateway ? { gatewayId: gateway.id } : {}) });
    const t = pdfText((await buildCourierSlip(o.id))!.bytes);
    for (const want of ["QA Slip Shop", "QA Receiver", "Pincode: 121007", "2 items", "12 pcs", "GSTIN: 06AABCU9603R1ZX", "DTDC", "Call before dispatch"]) {
      expect(t, want).toContain(want);
    }
    if (gateway) expect(t).toContain(gateway.name.toUpperCase());
    if (admin) expect(t).toContain(`Handled by: ${admin.name}`);
    expect(t).not.toContain("saved address");
  });

  it("slip: an order without its own details falls back to the shop's saved address, marked as such", async () => {
    const o = await order({});
    const t = pdfText((await buildCourierSlip(o.id))!.bytes);
    expect(t).toContain("TO (shop's saved address)");
    expect(t).toContain("QA Saved Shop");
  });

  it("slip: nothing to print when neither the order nor the shop has an address", async () => {
    await prisma.$runCommandRaw({ update: "Customer", updates: [{ q: { _id: { $oid: customerId } }, u: { $unset: { shippingDetails: "" } } }] });
    const o = await order({});
    expect(await buildCourierSlip(o.id)).toBeNull();
    await prisma.customer.update({ where: { id: customerId }, data: { shippingDetails: { ...SHIP, shopName: "QA Saved Shop" } } });
  });

  it("order PDF: contact, SKUs, site and the delivery block", async () => {
    const o = await order({ shippingDetails: { ...SHIP, altMobile: "9811113333" }, ...(gateway ? { gatewayId: gateway.id } : {}) });
    const t = pdfText((await buildOrderPdf(o.id))!.bytes);
    for (const want of ["SKU: QA-CHG-1", "SKU: QA-CBL-1", "Shop 9, QA Market", "Faridabad, Haryana - 121007", "Courier: DTDC", "06AABCU9603R1ZX", "Time"]) {
      expect(t, want).toContain(want);
    }
    if (gateway) expect(t).toContain(gateway.name);
  });
});
