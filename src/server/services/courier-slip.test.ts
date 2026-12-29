import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import {
  courierSlipFields,
  parseCourierSlipSize,
  renderCourierSlip,
  slipDateTime,
  slipFitScale,
  type CourierSlipData,
} from "./courier-slip";
import { PDFDocument } from "pdf-lib";

/** PDF text for assertions (same approach as order-pdf.test.ts: /Length-located streams, hex glyphs). */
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

const FULL: CourierSlipData = {
  orderNumber: "MD-TEST01",
  placedAt: new Date("2026-12-29T10:12:00Z"), // 3:42 pm IST
  itemCount: 46,
  lineCount: 7,
  shipping: {
    shopName: "Sharma Mobile Point",
    customerName: "Ravi Sharma",
    address: "Shop 12, Main Market, Sector 15",
    landmark: "Near Axis Bank",
    city: "Faridabad",
    state: "Haryana",
    pin: "121007",
    mobile: "9811112222",
    altMobile: "9811113333",
    courier: "Other",
    courierOther: "Shree Maruti",
  },
  sender: { senderName: "The Memory Deals", senderAddress: "Delhi", senderPhone: "8882767999" },
  gstNumber: "06AABCU9603R1ZX",
  accountContact: "Mohan Sharma",
  accountPhone: "9800000001",
  siteName: "Faridabad",
  orderNote: "Call before dispatch",
  handledBy: "Vivek",
};

describe("courier slip: every order and customer detail (owner, 29 Dec)", () => {
  it("prints order, counts, site, the whole address, all numbers, GSTIN, courier, note and handler", async () => {
    const t = pdfText(await renderCourierSlip(FULL));
    for (const want of [
      "ORDER #MD-TEST01",
      "FARIDABAD",
      "29-12-2026, 3:42 pm",
      "7 items",
      "46 pcs",
      "Shop name: Sharma Mobile Point",
      "Name: Ravi Sharma",
      "Contact: Mohan Sharma",
      "Address: Shop 12, Main Market, Sector 15",
      "Landmark: Near Axis Bank",
      "City: Faridabad",
      "State: Haryana",
      "Pincode: 121007",
      "Mobile no: 9811112222",
      "Alt mobile no: 9811113333",
      "Shop mobile: 9800000001",
      "GSTIN: 06AABCU9603R1ZX",
      "Shree Maruti",
      "Call before dispatch",
      "THE MEMORY DEALS",
      "Handled by: Vivek",
    ]) {
      expect(t, want).toContain(want);
    }
    // Stuck on the outside of the parcel: no money on it.
    expect(t).not.toMatch(/Rs\.|Total|Amount/);
  });

  it("skips what is not known and does not repeat the same person or number", async () => {
    const t = pdfText(
      await renderCourierSlip({
        ...FULL,
        gstNumber: null,
        siteName: null,
        orderNote: null,
        handledBy: null,
        accountContact: "Ravi Sharma",
        accountPhone: "+91 98111 12222",
        shipping: { ...FULL.shipping, landmark: "", altMobile: "", courier: "", courierOther: "" },
      }),
    );
    for (const gone of ["GSTIN", "FARIDABAD", "NOTE", "Handled by", "Contact:", "Shop mobile", "Landmark", "Alt mobile"]) {
      expect(t, gone).not.toContain(gone);
    }
    expect(t).toContain("Not given"); // courier left empty
  });

  it("marks an address taken from the shop's saved details", async () => {
    expect(pdfText(await renderCourierSlip({ ...FULL, savedAddress: true }))).toContain("TO (shop's saved address)");
  });

  it("fits a normal slip at full size and shrinks a very long one instead of clipping it", async () => {
    // A typical slip prints at full size; one with every extra filled in only a touch smaller.
    expect(await slipFitScale({ ...FULL, accountContact: null, accountPhone: null, orderNote: null }, "label")).toBe(1);
    expect(await slipFitScale(FULL, "label")).toBeGreaterThanOrEqual(0.85);
    const long: CourierSlipData = {
      ...FULL,
      shipping: {
        ...FULL.shipping,
        shopName: "Shree Ganesh Mobile Accessories and Repairing Centre Wholesale Retail",
        address: "Shop no 5, first floor, ".concat("Very long street name with many words ".repeat(8)),
      },
      orderNote: "Please pack the chargers separately and send the bill on WhatsApp. ".repeat(3),
    };
    const fit = await slipFitScale(long, "label");
    expect(fit).toBeLessThan(1);
    expect(fit).toBeGreaterThanOrEqual(0.55);
    const t = pdfText(await renderCourierSlip(long, "label"));
    expect(t).toContain("Pincode: 121007");
    expect(t).toContain("Handled by: Vivek"); // the last line is still on the page
    // A4 has room: no shrinking needed.
    expect(await slipFitScale(long, "A4")).toBe(1);
  });

  it("carries the black & white TMD logo and store name in a band at the top", async () => {
    const { PDFDocument, PDFDict, PDFName } = await import("pdf-lib");
    for (const size of ["label", "A4"] as const) {
      const bytes = await renderCourierSlip(FULL, size);
      expect(pdfText(bytes)).toContain("THE MEMORY DEALS");
      const xo = (await PDFDocument.load(bytes)).getPages()[0].node.Resources()?.lookup(PDFName.of("XObject"));
      expect(xo instanceof PDFDict ? xo.keys().length : 0).toBe(1);
    }
  });

  it("prints non-Latin text as ? without failing", async () => {
    const bytes = await renderCourierSlip({ ...FULL, shipping: { ...FULL.shipping, address: "शॉप नं 5, Sector 15" } });
    expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("uses India time for the date and time", () => {
    expect(slipDateTime(new Date("2026-12-28T19:00:00Z"))).toBe("29-12-2026, 12:30 am");
    expect(slipDateTime(new Date("2026-12-29T06:30:00Z"))).toBe("29-12-2026, 12:00 pm");
  });
});

describe("courierSlipFields: one field list for the PDF and the printable page", () => {
  it("lists every TO line in print order with the right emphasis", () => {
    const f = courierSlipFields(FULL);
    expect(f.to.map((x) => x.label)).toEqual([
      "Shop name",
      "Name",
      "Contact",
      "Address",
      "Landmark",
      "City",
      "State",
      "Pincode",
      "Mobile no",
      "Alt mobile no",
      "Shop mobile",
      "GSTIN",
    ]);
    expect(f.to.find((x) => x.label === "Pincode")).toMatchObject({ value: "121007", style: "pin" });
    expect(f.to.find((x) => x.label === "Shop name")?.style).toBe("shop");
    expect(f.to.find((x) => x.label === "Mobile no")?.style).toBe("mobile");
    expect(f.meta).toBe("29-12-2026, 3:42 pm  |  7 items  |  46 pcs");
    expect(f).toMatchObject({
      orderNumber: "MD-TEST01",
      siteName: "Faridabad",
      toTitle: "TO",
      courier: "Shree Maruti",
      note: "Call before dispatch",
      handledBy: "Vivek",
      from: { name: "The Memory Deals", address: "Delhi", phone: "8882767999" },
    });
  });

  it("never prints the same person or number twice, and leaves empty lines out", () => {
    const f = courierSlipFields({
      ...FULL,
      accountContact: "ravi sharma",
      accountPhone: "+91 98111 12222",
      gstNumber: null,
      orderNote: "  ",
      handledBy: null,
      siteName: null,
      sender: { senderName: "", senderAddress: "", senderPhone: "" },
      shipping: { ...FULL.shipping, landmark: "", altMobile: "" },
      savedAddress: true,
    });
    const labels = f.to.map((x) => x.label);
    expect(labels).not.toContain("Contact");
    expect(labels).not.toContain("Shop mobile");
    expect(labels).not.toContain("GSTIN");
    expect(labels).not.toContain("Landmark");
    expect(labels).not.toContain("Alt mobile no");
    expect(f.toTitle).toBe("TO (shop's saved address)");
    expect(f.note).toBeNull();
    expect(f.from).toBeNull();
    expect(f.siteName).toBeNull();
  });
});

describe("A5 slips (team's HP LaserJet, 29 Dec) and paper sizes", () => {
  it("reads a size from the link, else the store's default", () => {
    expect(parseCourierSlipSize("A5")).toBe("A5");
    expect(parseCourierSlipSize("A4")).toBe("A4");
    expect(parseCourierSlipSize("label")).toBe("label");
    expect(parseCourierSlipSize(null, "A5")).toBe("A5");
    expect(parseCourierSlipSize("junk", "A4")).toBe("A4");
    expect(parseCourierSlipSize(undefined)).toBe("label");
  });

  it("prints an A5 page (148 x 210 mm) with every detail", async () => {
    const bytes = await renderCourierSlip(FULL, "A5");
    const doc = await PDFDocument.load(bytes);
    const { width, height } = doc.getPage(0).getSize();
    expect(Math.round((width * 25.4) / 72)).toBe(148);
    expect(Math.round((height * 25.4) / 72)).toBe(210);
    const t = pdfText(bytes);
    for (const want of ["MD-TEST01", "Sharma Mobile Point", "121007", "9811112222", "Shree Maruti", "FARIDABAD"]) {
      expect(t).toContain(want);
    }
  });

  it("grows a short slip to fill an A5 sheet and shrinks a long one", async () => {
    const short = { ...FULL, accountContact: null, accountPhone: null, orderNote: null, handledBy: null, gstNumber: null };
    expect(await slipFitScale(short, "A5")).toBeGreaterThan(1);
    const long = { ...FULL, orderNote: "Please call before dispatch. ".repeat(40) };
    const fit = await slipFitScale(long, "A5");
    expect(fit).toBeLessThan(await slipFitScale(short, "A5"));
    expect(fit).toBeGreaterThanOrEqual(0.55);
  });
});
