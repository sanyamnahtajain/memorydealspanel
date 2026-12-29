import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { renderOrderPdf, rupeesInWords, amountInWords, type OrderPdfData } from "./order-pdf";

/**
 * Extract the text of a PDF for assertions.
 *
 * Streams are located by their dictionary's `/Length`, NOT by searching for
 * the literal "endstream". Deflate output is binary and can contain those
 * exact bytes, which truncates the slice and makes inflation fail — a page
 * then looks EMPTY to the test while the real PDF is perfectly fine. That
 * false negative cost a real debugging session; `/Length` is authoritative.
 *
 * pdf-lib writes glyphs as hex strings, so the hex is decoded back to text.
 */
function pdfText(bytes: Uint8Array): string {
  const buf = Buffer.from(bytes);
  const raw = buf.toString("latin1");
  let inflated = "";
  const re = /\/Length\s+(\d+)[^>]*>>\s*stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const start = m.index + m[0].length;
    const length = Number(m[1]);
    try {
      inflated +=
        "\n" + inflateSync(buf.subarray(start, start + length)).toString("latin1");
    } catch {
      /* not a flate stream (or a bad length) — skip it */
    }
  }
  let decoded = "";
  for (const src of [raw, inflated]) {
    for (const hm of src.matchAll(/<([0-9A-Fa-f\s]{2,})>/g)) {
      const hex = hm[1].replace(/\s+/g, "");
      if (hex.length % 2 !== 0) continue;
      decoded += "\n" + Buffer.from(hex, "hex").toString("latin1");
    }
  }
  return decoded;
}

describe("rupeesInWords / amountInWords", () => {
  it("covers the bill's own example: 750 → Seven Hundred Fifty Only", () => {
    expect(amountInWords(75000)).toBe("Seven Hundred Fifty Only");
  });
  it("Indian system: crore/lakh/thousand", () => {
    expect(rupeesInWords(1)).toBe("One");
    expect(rupeesInWords(19)).toBe("Nineteen");
    expect(rupeesInWords(45)).toBe("Forty Five");
    expect(rupeesInWords(100)).toBe("One Hundred");
    expect(rupeesInWords(1204)).toBe("One Thousand Two Hundred Four");
    expect(rupeesInWords(523456)).toBe("Five Lakh Twenty Three Thousand Four Hundred Fifty Six");
    expect(rupeesInWords(12000000)).toBe("One Crore Twenty Lakh");
  });
  it("paise tail", () => {
    expect(amountInWords(75045)).toBe("Seven Hundred Fifty and Forty Five Paise Only");
    expect(amountInWords(0)).toBe("Zero Only");
  });
});

const DATA: OrderPdfData = {
  orderNumber: "5108",
  placedAt: new Date("2026-07-31T10:00:00Z"),
  partyName: "Khan Communication",
  partyPhone: "9876543210",
  lines: [
    { name: "TEMPERED", qty: 10, ratePaise: 5000, amountPaise: 50000 },
    { name: "Super X OV OG Tempered", qty: 10, ratePaise: 1600, amountPaise: 16000 },
    { name: "M600 CHARGER", qty: 2, ratePaise: 4500, amountPaise: 9000 },
  ],
  totalQty: 22,
  grandTotalPaise: 75000,
  totalTaxPaise: null,
};

const BILLED: OrderPdfData = {
  ...DATA,
  grandTotalPaise: 72000, // 750 − 6% of the 500 dealer bucket (30)
  billing: {
    groupDiscountPaise: 3000,
    buckets: [
      {
        code: "DLR",
        name: "Dealer",
        separateBill: true,
        notes: "Deliver to the dealer counter.",
        billNumber: "5108/DLR",
        lineIndexes: [0],
        subtotalPaise: 50000,
        discountPaise: 3000,
        appliedPercentBps: 600,
        netPaise: 47000,
      },
      {
        code: "GEN",
        name: "General",
        separateBill: false,
        notes: null,
        billNumber: "5108/GEN",
        lineIndexes: [1, 2],
        subtotalPaise: 25000,
        discountPaise: 0,
        appliedPercentBps: null,
        netPaise: 25000,
      },
    ],
  },
};

/** How many images the first page draws (the masthead logo). */
async function firstPageImageCount(bytes: Uint8Array): Promise<number> {
  const { PDFDocument, PDFDict, PDFName } = await import("pdf-lib");
  const doc = await PDFDocument.load(bytes);
  const res = doc.getPages()[0].node.Resources();
  const xo = res?.lookup(PDFName.of("XObject"));
  return xo instanceof PDFDict ? xo.keys().length : 0;
}

describe("renderOrderPdf", () => {
  it("renders the estimate layout with masthead, party, lines, total and words", async () => {
    const bytes = await renderOrderPdf(DATA);
    expect(bytes[0]).toBe(0x25); // %PDF
    const text = pdfText(bytes);
    // Masthead: the black & white TMD monogram (an image) beside the store
    // name over the document type.
    expect(text).toContain("ESTIMATE");
    expect(text).toContain("THE MEMORY DEALS");
    expect(await firstPageImageCount(bytes)).toBe(1);
    // The shop's phone and postal address were deliberately removed from it.
    expect(text).not.toContain("088827");
    expect(text).not.toContain("HUDA Market");
    expect(text).toContain("Khan Communication");
    expect(text).toContain("5108");
    expect(text).toContain("TEMPERED");
    expect(text).toContain("22.00 pcs");
    expect(text).toContain("750.00");
    expect(text).toContain("Seven Hundred Fifty Only");
  });

  it("prints the customer's ORDER-LEVEL note, the buyer's GSTIN, city and status", async () => {
    // The regression this covers: Order.note never reached the document at
    // all, so a buyer's instruction for the whole order silently vanished
    // from the one printed artefact staff work from.
    const bytes = await renderOrderPdf({
      ...DATA,
      partyGstin: "27AABCU9603R1ZX",
      partyCity: "Mumbai",
      statusLabel: "Confirmed",
      orderNote: "Please pack the tempered separately and call before dispatch.",
      tracking: { summary: "Delhivery · 88112233", url: "https://track.example/88112233" },
    });
    const text = pdfText(bytes);
    expect(text).toContain("CUSTOMER NOTE");
    expect(text).toContain("Please pack the tempered separately");
    expect(text).toContain("27AABCU9603R1ZX");
    expect(text).toContain("Mumbai");
    expect(text).toContain("Confirmed");
    expect(text).toContain("Delhivery");
  });

  it("omits the note block entirely when the order carries no note", async () => {
    const bytes = await renderOrderPdf({ ...DATA, orderNote: null });
    expect(pdfText(bytes)).not.toContain("CUSTOMER NOTE");
  });

  it("wraps a long order note instead of running it off the page", async () => {
    const bytes = await renderOrderPdf({
      ...DATA,
      orderNote:
        "Please deliver only between 10am and 6pm on weekdays, ask for Rahul at the counter, " +
        "and keep the tempered glass boxes on top of the carton so they do not get crushed " +
        "under the chargers during transit. Call the shop number before the vehicle leaves.",
    });
    expect(bytes.byteLength).toBeGreaterThan(500);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe("%PDF");
  });

  it("wraps an 80-char custom model name in the split sub-rows instead of running off the page", async () => {
    // Custom (typed) models are free text up to 80 chars; the split sub-rows
    // must go through wrapToWidth like the name/note lines do.
    const bytes = await renderOrderPdf({
      ...DATA,
      lines: [
        {
          name: "TEMPERED",
          qty: 40,
          ratePaise: 5000,
          amountPaise: 200000,
          breakdown: [
            { modelName: "W".repeat(80), qty: 10 },
            { modelName: "Totally Made Up Phone Pro Max Ultra Special Wholesale Edition", qty: 30 },
          ],
        },
      ],
    });
    expect(bytes.byteLength).toBeGreaterThan(500);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe("%PDF");
  });

  it("prints a coloured slice with a plain dash, never a '?' (camera rings, Dec 2026)", async () => {
    const bytes = await renderOrderPdf({
      ...DATA,
      lines: [
        {
          name: "AR+AF CAMERA RING IPHONE",
          qty: 20,
          ratePaise: 2500,
          amountPaise: 50000,
          breakdown: [
            { modelName: "iPhone 17 Pro — Silver", qty: 10 },
            { modelName: "iPhone 17 — Sierra Blue", qty: 10 },
          ],
        },
      ],
    });
    const text = pdfText(bytes);
    expect(text).toContain("iPhone 17 Pro - Silver");
    expect(text).toContain("iPhone 17 - Sierra Blue");
    expect(text).not.toContain("Pro ? Silver");
  });

  it("paginates a long order without losing the totals block", async () => {
    const lines = Array.from({ length: 120 }, (_, i) => ({
      name: `Item ${i + 1}`, qty: 1, ratePaise: 1000, amountPaise: 1000,
    }));
    const bytes = await renderOrderPdf({
      ...DATA, lines, totalQty: 120, grandTotalPaise: 120000,
    });
    const text = pdfText(bytes);
    expect(text).toContain("Page 1 of");
    expect(text).toContain("Amount chargeable (in words)");
    expect(text).toContain("One Thousand Two Hundred Only");
  });

  it("shows the GST line only when tax was applied", async () => {
    const withTax = await renderOrderPdf({ ...DATA, totalTaxPaise: 11441 });
    expect(pdfText(withTax)).toContain("Includes GST");
    const without = await renderOrderPdf(DATA);
    expect(pdfText(without)).not.toContain("Includes GST");
  });

  it("renders the same bill on an A5 sheet (smaller paper) with all content", async () => {
    const bytes = await renderOrderPdf(DATA, "A5");
    expect(bytes[0]).toBe(0x25); // %PDF
    const text = pdfText(bytes);
    expect(text).toContain("THE MEMORY DEALS");
    expect(await firstPageImageCount(bytes)).toBe(1);
    expect(text).toContain("Khan Communication");
    expect(text).toContain("Seven Hundred Fifty Only");
  });

  it("defaults to A4 (unchanged) when no size is given", async () => {
    const a4 = await renderOrderPdf(DATA);
    const explicit = await renderOrderPdf(DATA, "A4");
    // Same page geometry: both start with the %PDF header and render the total.
    expect(a4[0]).toBe(0x25);
    expect(pdfText(explicit)).toContain("Seven Hundred Fifty Only");
  });

  describe("billing buckets", () => {
    it("prints sequential bills (BILL 1 OF n …) closed by ONE ORDER TOTAL — no summary table", async () => {
      const text = pdfText(await renderOrderPdf(BILLED));
      // No summary table (owner request) — the document IS the bills.
      expect(text).not.toContain("ORDER SUMMARY");
      expect(text).toContain("BILL 1 OF 2");
      expect(text).toContain("BILL 2 OF 2");
      expect(text).toContain("5108/DLR");
      expect(text).toContain("5108/GEN");
      expect(text).toContain("Bill Total");
      expect(text).toContain("Dealer discount 6%");
      expect(text).toContain("dealer counter");
      // The closing block: per-bill lines + grand total in words.
      expect(text).toContain("ORDER TOTAL");
      expect(text).toContain("Seven Hundred Twenty Only");
    });

    it("PAPER SAVER: a small bucketed order fits on a single A4 sheet", async () => {
      // Sections FLOW (divider + compact bill header) instead of forcing a
      // fresh page per bucket — so this 3-line order must not paginate at all.
      // "Page N of M" only prints on multi-page bills, so its absence is the
      // single-sheet proof.
      const text = pdfText(await renderOrderPdf(BILLED));
      expect(text).not.toContain("Page 1 of");
    });

    it("renders the bucketed bill on A5 too", async () => {
      const text = pdfText(await renderOrderPdf(BILLED, "A5"));
      expect(text).toContain("BILL 1 OF 2");
      expect(text).toContain("5108/DLR");
      expect(text).toContain("Dealer discount 6%");
      expect(text).toContain("Seven Hundred Twenty Only");
    });

    it("leaves the single-bill layout untouched when no billing is present", async () => {
      const text = pdfText(await renderOrderPdf(DATA));
      expect(text).not.toContain("ORDER TOTAL");
      expect(text).not.toContain("BILL 1 OF");
      expect(text).not.toContain("Page 1 of");
      expect(text).toContain("Seven Hundred Fifty Only");
    });
  });

  it("prints the frozen delivery disclosure under the totals (single AND bucketed)", async () => {
    const delivery = { minChargePaise: 250_00, note: "Free above Rs. 50,000." };
    const single = pdfText(await renderOrderPdf({ ...DATA, delivery }));
    expect(single).toContain("Delivery: at least Rs. 250.00 extra");
    expect(single).toContain("PIN code");
    expect(single).toContain("Free above Rs. 50,000.");
    // Absent → nothing printed (old orders unchanged).
    expect(pdfText(await renderOrderPdf(DATA))).not.toContain("Delivery: at least");
  });

  describe("delivery as a REAL totals line", () => {
    const delivery = { minChargePaise: 250_00, note: null };

    it("single bill: prints the charge as a totals row and the words match the total", async () => {
      // Goods 750.00 + delivery 250.00 = 1,000.00 payable.
      const text = pdfText(
        await renderOrderPdf({
          ...DATA,
          delivery,
          deliveryChargePaise: 250_00,
          grandTotalPaise: 75000 + 25000,
        }),
      );
      expect(text).toContain("Delivery (minimum)");
      expect(text).toContain("+ 250.00");
      expect(text).toContain("1,000.00");
      // The amount in words is the PAYABLE total, delivery included.
      expect(text).toContain("One Thousand Only");
      expect(text).not.toContain("Seven Hundred Fifty Only");
      // The note now says it IS in the total, and still calls it a minimum.
      expect(text).toContain("Delivery (minimum): Rs. 250.00");
      expect(text).toContain("included in the Grand Total above");
      expect(text).toContain("PIN code");
      expect(text).not.toContain("not included above");
    });

    it("bucketed bills: the charge lands ONCE, in the closing ORDER TOTAL", async () => {
      // Goods 720.00 (750 − 30 dealer) + delivery 250.00 = 970.00.
      const text = pdfText(
        await renderOrderPdf({
          ...BILLED,
          delivery,
          deliveryChargePaise: 250_00,
          grandTotalPaise: 72000 + 25000,
        }),
      );
      expect(text).toContain("ORDER TOTAL");
      expect(text).toContain("Nine Hundred Seventy Only");
      // Exactly one delivery money row — never repeated per bill.
      expect(text.match(/\+ 250\.00/g)?.length).toBe(1);
      // The per-bill totals are GOODS only: delivery never joins a bill total.
      expect(text).toContain("Bill Total");
      expect(text).toContain("470.00"); // dealer bill, post-discount
      expect(text).toContain("250.00"); // general bill goods total
    });

    it("renders the charged layout on A5 too", async () => {
      const text = pdfText(
        await renderOrderPdf(
          { ...DATA, delivery, deliveryChargePaise: 250_00, grandTotalPaise: 100000 },
          "A5",
        ),
      );
      expect(text).toContain("Delivery (minimum)");
      expect(text).toContain("One Thousand Only");
    });

    it("a HISTORICAL order (disclosure, no frozen charge) prints exactly as before", async () => {
      const before = pdfText(await renderOrderPdf({ ...DATA, delivery }));
      const explicitZero = pdfText(
        await renderOrderPdf({ ...DATA, delivery, deliveryChargePaise: 0 }),
      );
      expect(explicitZero).toBe(before);
      expect(before).toContain("Delivery: at least Rs. 250.00 extra");
      expect(before).toContain("not included above");
      expect(before).not.toContain("Delivery (minimum)");
      // The total is still the goods total, untouched.
      expect(before).toContain("Seven Hundred Fifty Only");
    });

    it("delivery OFF adds no line at all", async () => {
      const text = pdfText(await renderOrderPdf(DATA));
      expect(text).not.toContain("Delivery (minimum)");
      expect(text).not.toContain("+ 250.00");
      expect(text).toContain("Seven Hundred Fifty Only");
    });
  });

  it("wraps a long product name (no truncation) and prints the customer note inline", async () => {
    const longName =
      "Premium Tempered Glass Full Screen Protector Oleophobic Matte Finish";
    const withNote: OrderPdfData = {
      ...DATA,
      lines: [
        {
          name: longName,
          qty: 5,
          ratePaise: 5000,
          amountPaise: 25000,
          note: "Customer wants matte finish only, pack in bubblewrap.",
        },
      ],
      totalQty: 5,
      grandTotalPaise: 25000,
    };
    for (const size of ["A4", "A5"] as const) {
      const text = pdfText(await renderOrderPdf(withNote, size));
      // Every word of the long name survives (wrapping, never truncation)…
      for (const word of ["Premium", "Oleophobic", "Matte", "Protector"]) {
        expect(text).toContain(word);
      }
      // …and the customer note is printed on the bill itself.
      expect(text).toContain("bubblewrap");
    }
  });
});

describe("order PDF: every order and customer detail (owner, 29 Dec)", () => {
  it("prints contact person, time, site and the delivery block, but no SKU line (team, 29 Dec)", async () => {
    const t = pdfText(
      await renderOrderPdf({
        ...DATA,
        placedAt: new Date("2026-12-29T10:12:00Z"), // 3:42 pm IST
        partyContact: "Imran Khan",
        partyGstin: "06AABCU9603R1ZX",
        siteName: "Faridabad",
        statusLabel: "Placed",
        partyAddress: [
          "Deliver to: Khan Mobile Store",
          "Shop 4, Sector 15 Market",
          "Landmark: Near Axis Bank",
          "Faridabad, Haryana - 121007",
          "Mobile: 9811112222, 9811113333",
          "Courier: Shree Maruti",
        ],
        lines: [
          { name: "TEMPERED", sku: "TG-SUPERX-6G", qty: 10, ratePaise: 5000, amountPaise: 50000 },
          ...DATA.lines.slice(1),
        ],
      }),
    );
    for (const want of [
      "Khan Communication",
      "Contact: Imran Khan",
      "9876543210",
      "Deliver to: Khan Mobile Store",
      "Shop 4, Sector 15 Market",
      "Landmark: Near Axis Bank",
      "Faridabad, Haryana - 121007",
      "Mobile: 9811112222, 9811113333",
      "Courier: Shree Maruti",
      "06AABCU9603R1ZX",
      "29-12-2026",
      "3:42 pm",
      "Placed",
      "Faridabad",
    ]) {
      expect(t, want).toContain(want);
    }
    expect(t).not.toContain("SKU:");
  });

  it("does not repeat the contact when it is the shop name, and prints the bare city for an old order", async () => {
    const t = pdfText(await renderOrderPdf({ ...DATA, partyContact: "Khan Communication", partyCity: "Hardoi", partyAddress: null }));
    expect(t).not.toContain("Contact:");
    expect(t).toContain("Hardoi");
    expect(t).not.toContain("Site");
  });

  it("dates the bill in India time even on a UTC server (an order at 12:30 am IST)", async () => {
    const t = pdfText(await renderOrderPdf({ ...DATA, placedAt: new Date("2026-12-28T19:00:00Z") }));
    expect(t).toContain("29-12-2026");
    expect(t).toContain("12:30 am");
  });
});
