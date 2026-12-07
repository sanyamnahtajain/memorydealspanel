import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";
import { listDeviceBrands, searchDeviceModels } from "./device-models";

/**
 * The per-model picker's search against the local MongoDB. Scoped to QA rows
 * through `ids` (the product allow-list path), so the real master list in the
 * dev DB never shifts the expectations.
 *
 * Customer report (Dec 2026): a Samsung glass's picker opened on iPhones,
 * because models were listed A–Z by brand label.
 */

const TAG = `qa${Date.now().toString(36)}`;
const ids: string[] = [];

const ROWS: { name: string; brandName: string | null; sortOrder?: number }[] = [
  { name: `iPhone 12 ${TAG}`, brandName: "Apple" },
  { name: `IPHONE XR ${TAG}`, brandName: "APPLE" },
  { name: `Galaxy S10 ${TAG}`, brandName: "Samsung" },
  { name: `Galaxy S9 ${TAG}`, brandName: "Samsung" },
  { name: `GALAXY S23 ${TAG}`, brandName: "SAMSUNG" },
  { name: `itel S23 ${TAG}`, brandName: "itel" },
  { name: `Vivo Y20 ${TAG}`, brandName: "Vivo" },
  { name: `44MM SQUARE ${TAG}`, brandName: null },
];

beforeAll(async () => {
  for (const [i, r] of ROWS.entries()) {
    const m = await prisma.deviceModel.create({
      data: { name: r.name, slug: `${TAG}-${i}`, brandName: r.brandName, sortOrder: 0, status: "ACTIVE" },
      select: { id: true },
    });
    ids.push(m.id);
  }
});

afterAll(async () => {
  await prisma.deviceModel.deleteMany({ where: { id: { in: ids } } });
});

const names = (rows: { name: string }[]) => rows.map((r) => r.name.replace(` ${TAG}`, ""));

describe("searchDeviceModels", () => {
  it("with nothing typed lists brands in shop order — Samsung, not Apple, first", async () => {
    const rows = await searchDeviceModels("", { ids });
    expect(names(rows)).toEqual([
      "Galaxy S9", // natural order: S9 before S10
      "Galaxy S10",
      "GALAXY S23",
      "iPhone 12",
      "IPHONE XR",
      "Vivo Y20",
      "itel S23",
      "44MM SQUARE",
    ]);
    // Labels come back canonical, never "APPLE"/"SAMSUNG".
    expect(new Set(rows.map((r) => r.brandName))).toEqual(
      new Set(["Samsung", "Apple", "Vivo", "itel", "Smartwatch"]),
    );
  });

  it("puts the product's own brand first", async () => {
    const rows = await searchDeviceModels("", { ids, preferBrands: ["Vivo"] });
    expect(names(rows)[0]).toBe("Vivo Y20");
  });

  it("filters to one brand, whatever the label's case", async () => {
    expect(names(await searchDeviceModels("", { ids, brand: "samsung" }))).toEqual([
      "Galaxy S9",
      "Galaxy S10",
      "GALAXY S23",
    ]);
    expect(names(await searchDeviceModels("", { ids, brand: "Apple" }))).toEqual(["iPhone 12", "IPHONE XR"]);
  });

  it("matches every typed word in any order, through brand words too", async () => {
    expect(names(await searchDeviceModels("samsung s23", { ids }))).toEqual(["GALAXY S23"]);
    expect(names(await searchDeviceModels("iphone", { ids }))).toEqual(["iPhone 12", "IPHONE XR"]);
    // Same model number, two brands: the preferred brand wins the tie.
    expect(names(await searchDeviceModels("s23", { ids, preferBrands: ["itel"] }))).toEqual([
      "itel S23",
      "GALAXY S23",
    ]);
    expect(await searchDeviceModels("pixel", { ids })).toEqual([]);
  });
});

describe("listDeviceBrands", () => {
  it("merges label spellings and counts per brand, in shop order", async () => {
    expect(await listDeviceBrands(ids)).toEqual([
      { label: "Samsung", count: 3 },
      { label: "Apple", count: 2 },
      { label: "Vivo", count: 1 },
      { label: "itel", count: 1 },
      { label: "Smartwatch", count: 1 },
    ]);
  });
});
