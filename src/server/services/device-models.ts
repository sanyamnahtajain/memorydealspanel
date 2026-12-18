import type { Prisma } from "@prisma/client";

import { prisma } from "@/server/db";
import { makeUniqueSlug } from "@/lib/slug";
import type { EntityStatus } from "@/lib/schemas/shared";
import {
  createDeviceModelSchema,
  updateDeviceModelSchema,
  type CreateDeviceModelInput,
  type UpdateDeviceModelInput,
} from "@/lib/schemas/device-model";
import { parseAllocation } from "@/lib/allocation";
import {
  canonicalBrand,
  compareModelsDefault,
  modelNameKey,
  tidyModelName,
  modelBrand,
  rankModels,
  summarizeBrands,
  type BrandedModel,
} from "@/lib/device-brands";

/**
 * DeviceModel master service (the Brand-service pattern).
 *
 * Owns every model mutation: slug generation, bulk paste import, lifecycle.
 * Transport concerns (auth, audit, revalidation) live in
 * `@/server/actions/device-models`.
 *
 * DELETE POLICY: a model referenced by any product's allocation restriction or
 * any live cart breakdown refuses to delete — deactivate instead. Order
 * snapshots carry model NAMES (frozen), so history never blocks lifecycle.
 */

const MODEL_SELECT = {
  id: true,
  name: true,
  slug: true,
  brandName: true,
  status: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.DeviceModelSelect;

export interface DeviceModelRowData {
  id: string;
  name: string;
  slug: string;
  brandName: string | null;
  status: EntityStatus;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Option shape for pickers: id + display name + canonical brand label. */
export interface DeviceModelOption {
  id: string;
  name: string;
  brandName: string | null;
}

export class DeviceModelInUseError extends Error {
  constructor() {
    super(
      "This model is referenced by a product or a customer's cart. Deactivate it instead of deleting.",
    );
    this.name = "DeviceModelInUseError";
  }
}

export class DuplicateDeviceModelError extends Error {
  constructor(name: string) {
    super(`A model named "${name}" already exists.`);
    this.name = "DuplicateDeviceModelError";
  }
}

/**
 * A model already named this, in any case or spacing ("Iphone 17 pro" vs
 * "iPhone 17 Pro")? Case variants were how duplicates got in (Dec 2026).
 */
async function sameNameExists(name: string, exceptId?: string): Promise<boolean> {
  const key = modelNameKey(name);
  // The master is a few hundred rows: one read beats a fragile regex query.
  const rows = await prisma.deviceModel.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true } });
  return rows.some((r) => r.id !== exceptId && modelNameKey(r.name) === key);
}

function slugExists(slug: string): Promise<boolean> {
  return prisma.deviceModel
    .findUnique({ where: { slug }, select: { id: true } })
    .then((row) => row !== null);
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

/** Every model, brand-grouped ordering for the admin manager. */
export function listDeviceModels(): Promise<DeviceModelRowData[]> {
  return prisma.deviceModel.findMany({
    orderBy: [{ brandName: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
    select: MODEL_SELECT,
  });
}

/** ACTIVE models as picker options. */
export function listActiveDeviceModels(): Promise<DeviceModelOption[]> {
  return prisma.deviceModel.findMany({
    where: { status: "ACTIVE" },
    orderBy: [{ brandName: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, brandName: true },
  });
}

export interface DeviceBrandOption {
  /** Canonical label ("Samsung", never "SAMSUNG"). */
  label: string;
  count: number;
}

/**
 * Every ACTIVE model in scope (a product's allow-list, or all), brand
 * resolved, in default display order. The picker loads this ONCE and
 * filters on the device; the master list is a few hundred rows (~35 KB).
 * If it ever grows past a few thousand, page this instead.
 */
export async function listPickerModels(ids?: string[] | null): Promise<BrandedModel[]> {
  const rows = await prisma.deviceModel.findMany({
    where: { status: "ACTIVE", ...(ids && ids.length > 0 ? { id: { in: ids } } : {}) },
    select: { id: true, name: true, brandName: true, sortOrder: true },
  });
  return rows
    .map((r) => ({ id: r.id, name: r.name, brand: modelBrand(r), sortOrder: r.sortOrder }))
    .sort(compareModelsDefault)
    .map(({ id, name, brand }) => ({ id, name, brand }));
}

/** Brand buttons for a picker: every brand in scope with its model count, shop order. */
export async function listDeviceBrands(ids?: string[] | null): Promise<DeviceBrandOption[]> {
  return summarizeBrands(await listPickerModels(ids));
}

/**
 * Ranked search over ACTIVE models (admin restriction picker, and any
 * caller without the whole list). Same rules as the storefront picker —
 * see `rankModels` in `@/lib/device-brands`.
 */
export async function searchDeviceModels(
  query: string,
  opts: {
    limit?: number;
    ids?: string[] | null;
    brand?: string | null;
    preferBrands?: readonly string[];
  } = {},
): Promise<DeviceModelOption[]> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  return rankModels(await listPickerModels(opts.ids), {
    query,
    brand: opts.brand,
    preferBrands: opts.preferBrands,
  })
    .slice(0, limit)
    .map((m) => ({ id: m.id, name: m.name, brandName: m.brand }));
}

/**
 * Models this customer has ordered before, most-ordered first — the
 * "Ordered before" shortcut for repeat buyers. Order lines freeze model
 * NAMES, so names are matched back to the master (case-insensitive) and
 * only models still in `scope` are returned.
 */
/**
 * The model behind a frozen order-line name (lowercased-name → id map). A
 * coloured slice is frozen as "iPhone 17 Pro — Orange", so when the whole
 * name isn't a model, the part before the last " — " is tried.
 */
export function modelIdForOrderedName(
  byName: ReadonlyMap<string, string>,
  modelName: string,
): string | undefined {
  const name = modelName.trim().toLowerCase();
  const exact = byName.get(name);
  if (exact) return exact;
  const cut = name.lastIndexOf(" — ");
  return cut > 0 ? byName.get(name.slice(0, cut).trim()) : undefined;
}

export async function customerUsualModels(
  customerId: string,
  scope: readonly BrandedModel[],
  max = 40,
): Promise<string[]> {
  const orders = await prisma.order.findMany({
    where: { customerId, status: { not: "CANCELLED" } },
    orderBy: { placedAt: "desc" },
    take: 60,
    select: { items: true },
  });
  const byName = new Map(scope.map((m) => [m.name.trim().toLowerCase(), m.id] as const));
  const score = new Map<string, number>();
  for (const o of orders) {
    for (const item of Array.isArray(o.items) ? (o.items as { breakdown?: unknown }[]) : []) {
      if (!Array.isArray(item?.breakdown)) continue;
      for (const e of item.breakdown as { modelName?: unknown; qty?: unknown }[]) {
        const id = typeof e?.modelName === "string" ? modelIdForOrderedName(byName, e.modelName) : undefined;
        if (id) score.set(id, (score.get(id) ?? 0) + 1);
      }
    }
  }
  return [...score.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([id]) => id);
}

/* ------------------------------------------------------------------ */
/* Mutations                                                           */
/* ------------------------------------------------------------------ */

export async function createDeviceModel(
  input: CreateDeviceModelInput,
): Promise<DeviceModelRowData> {
  const parsed = createDeviceModelSchema.parse(input);
  const data = { ...parsed, name: tidyModelName(parsed.name) };
  if (await sameNameExists(data.name)) throw new DuplicateDeviceModelError(data.name);
  const slug = await makeUniqueSlug(data.name, slugExists);
  try {
    return await prisma.deviceModel.create({
      data: {
        name: data.name,
        slug,
        // One spelling per brand ("APPLE" → "Apple"), so lists never split.
        brandName: canonicalBrand(data.brandName),
        sortOrder: data.sortOrder,
        status: data.status,
      },
      select: MODEL_SELECT,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new DuplicateDeviceModelError(data.name);
    throw error;
  }
}

export async function updateDeviceModel(
  id: string,
  patch: UpdateDeviceModelInput,
): Promise<DeviceModelRowData> {
  const data = updateDeviceModelSchema.parse(patch);
  const update: Prisma.DeviceModelUpdateInput = {};
  if (data.name !== undefined) {
    const name = tidyModelName(data.name);
    if (await sameNameExists(name, id)) throw new DuplicateDeviceModelError(name);
    update.name = name;
    // A rename regenerates the slug (Brand behaviour).
    update.slug = await makeUniqueSlug(name, slugExists);
  }
  if (data.brandName !== undefined) update.brandName = canonicalBrand(data.brandName);
  if (data.sortOrder !== undefined) update.sortOrder = data.sortOrder;
  if (data.status !== undefined) update.status = data.status;
  try {
    return await prisma.deviceModel.update({
      where: { id },
      data: update,
      select: MODEL_SELECT,
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new DuplicateDeviceModelError(data.name ?? "");
    }
    throw error;
  }
}

export function setDeviceModelStatus(
  id: string,
  status: EntityStatus,
): Promise<DeviceModelRowData> {
  return prisma.deviceModel.update({
    where: { id },
    data: { status },
    select: MODEL_SELECT,
  });
}

export async function deleteDeviceModel(id: string): Promise<void> {
  // In-use guard 1: any live cart breakdown referencing this model. The
  // breakdown is JSON, so scan candidate rows (bounded: carts are small).
  const cartRows = await prisma.cartItem.findMany({
    where: { breakdown: { isSet: true } },
    select: { breakdown: true },
    take: 5000,
  });
  const inCart = cartRows.some((row) =>
    Array.isArray(row.breakdown)
      ? (row.breakdown as { modelId?: string }[]).some((e) => e.modelId === id)
      : false,
  );
  if (inCart) throw new DeviceModelInUseError();

  // In-use guard 2: any product allocation restricted to this model.
  const productRows = await prisma.product.findMany({
    where: { allocation: { isSet: true } },
    select: { allocation: true },
    take: 5000,
  });
  const inProduct = productRows.some((row) => {
    const alloc = parseAllocation(row.allocation);
    return alloc ? alloc.modelIds.includes(id) : false;
  });
  if (inProduct) throw new DeviceModelInUseError();

  await prisma.deviceModel.delete({ where: { id } });
}

/* ------------------------------------------------------------------ */
/* Bulk paste import                                                   */
/* ------------------------------------------------------------------ */

export interface BulkCreateReport {
  created: number;
  skippedExisting: string[];
  invalid: string[];
}

/**
 * Import models from pasted text: one per line, optionally
 * "Brand | Model" / "Brand<TAB>Model". Case-insensitive de-dupe within the
 * paste AND against the DB. Never throws on a bad line — it lands in the
 * report so the admin can fix and re-paste (idempotent by design).
 */
export async function bulkCreateDeviceModels(
  text: string,
): Promise<BulkCreateReport> {
  const report: BulkCreateReport = {
    created: 0,
    skippedExisting: [],
    invalid: [],
  };

  const seen = new Set<string>();
  const parsed: { name: string; brandName: string | null }[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(/\t|\|/).map((p) => p.trim());
    const [brandName, rawName] =
      parts.length >= 2 && parts[1] ? [parts[0] || null, parts[1]] : [null, parts[0]];
    const name = rawName ? tidyModelName(rawName) : rawName;
    if (!name || name.length < 2 || name.length > 80) {
      report.invalid.push(line);
      continue;
    }
    const key = modelNameKey(name);
    if (seen.has(key)) continue; // silent within-paste de-dupe
    seen.add(key);
    parsed.push({ name, brandName });
  }
  if (parsed.length === 0) return report;

  // One read resolves which names already exist (any case or spacing).
  const existing = await prisma.deviceModel.findMany({ select: { name: true } });
  const existingLower = new Set(existing.map((e) => modelNameKey(e.name)));

  let sortOrder =
    ((await prisma.deviceModel.aggregate({ _max: { sortOrder: true } }))._max
      .sortOrder ?? 0) + 1;

  for (const p of parsed) {
    if (existingLower.has(modelNameKey(p.name))) {
      report.skippedExisting.push(p.name);
      continue;
    }
    const slug = await makeUniqueSlug(p.name, slugExists);
    try {
      await prisma.deviceModel.create({
        data: {
          name: p.name,
          slug,
          brandName: canonicalBrand(p.brandName),
          sortOrder: sortOrder++,
          status: "ACTIVE",
        },
      });
      report.created += 1;
    } catch (error) {
      // Unique race (concurrent paste) — count as existing, keep going.
      if (isUniqueViolation(error)) report.skippedExisting.push(p.name);
      else throw error;
    }
  }
  return report;
}

/* ------------------------------------------------------------------ */

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}
