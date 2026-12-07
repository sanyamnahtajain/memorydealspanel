/**
 * One spelling per phone model on the DeviceModel master.
 *
 *  1. MERGE case-variant duplicates ("Iphone 17" + "iPhone 17"): keep one,
 *     move every stored reference onto it — product restrictions, category
 *     defaults, live cart splits (quantities summed if a cart had both) —
 *     and set the other INACTIVE. Nothing is deleted; orders keep their
 *     frozen names, so history is untouched.
 *  2. TIDY names ("GALAXY S26 ULTRA" → "Galaxy S26 Ultra") with the same
 *     rule every admin save now applies (tidyModelName, src/lib/device-brands).
 *
 * Writes a JSON backup of every document it would touch, then changes
 * nothing unless --apply is passed.
 *
 *   npx tsx scripts/tidy-device-models.mts          # dry run
 *   npx tsx scripts/tidy-device-models.mts --apply  # write
 */
import { writeFileSync } from "node:fs";

import { prisma } from "../src/server/db";
import { modelNameKey, tidyModelName } from "../src/lib/device-brands";

const apply = process.argv.includes("--apply");

type Alloc = { kind?: string; required?: boolean; modelIds?: string[] } & Record<string, unknown>;
type Entry = { modelId?: string; qty?: number } & Record<string, unknown>;

const models = await prisma.deviceModel.findMany({
  select: { id: true, name: true, status: true, createdAt: true },
});
const products = (await prisma.product.findMany({ select: { id: true, name: true, allocation: true } })).filter(
  (p) => Array.isArray((p.allocation as Alloc | null)?.modelIds),
);
const categories = (await prisma.category.findMany({ select: { id: true, name: true, defaultAllocation: true } })).filter(
  (c) => Array.isArray((c.defaultAllocation as Alloc | null)?.modelIds),
);
const carts = (await prisma.cartItem.findMany({ select: { id: true, breakdown: true } })).filter((c) =>
  Array.isArray(c.breakdown),
);

// How often each model is referenced — the busier copy is the safer keeper.
const refs = new Map<string, number>();
const bump = (id: string | undefined) => id && refs.set(id, (refs.get(id) ?? 0) + 1);
for (const p of products) for (const id of (p.allocation as Alloc).modelIds!) bump(id);
for (const c of categories) for (const id of (c.defaultAllocation as Alloc).modelIds!) bump(id);
for (const c of carts) for (const e of c.breakdown as Entry[]) bump(e?.modelId);

// ---- 1. duplicates among ACTIVE models -----------------------------------
const groups = new Map<string, typeof models>();
for (const m of models.filter((x) => x.status === "ACTIVE")) {
  const k = modelNameKey(m.name);
  groups.set(k, [...(groups.get(k) ?? []), m]);
}
const remap = new Map<string, string>(); // dropped id → keeper id
const keepers = new Map<string, string>(); // keeper id → final name
for (const group of groups.values()) {
  if (group.length < 2) continue;
  const tidy = tidyModelName(group[0].name);
  const keeper = [...group].sort(
    (a, b) =>
      Number(b.name === tidy) - Number(a.name === tidy) ||
      (refs.get(b.id) ?? 0) - (refs.get(a.id) ?? 0) ||
      a.createdAt.getTime() - b.createdAt.getTime(),
  )[0];
  for (const m of group) if (m.id !== keeper.id) remap.set(m.id, keeper.id);
  keepers.set(keeper.id, tidy);
}

// ---- 2. renames ------------------------------------------------------------
const taken = new Set(models.map((m) => m.name));
const renames: { id: string; from: string; to: string }[] = [];
const skipped: string[] = [];
for (const m of models) {
  if (m.status !== "ACTIVE" || remap.has(m.id)) continue;
  const to = keepers.get(m.id) ?? tidyModelName(m.name);
  if (to === m.name) continue;
  // The exact tidy name may belong to a dropped duplicate (case-sensitive
  // unique index): it is renamed out of the way below.
  const holder = models.find((x) => x.name === to);
  if (holder && !remap.has(holder.id)) {
    skipped.push(`${m.name} → ${to} (name used by ${holder.status} model)`);
    continue;
  }
  renames.push({ id: m.id, from: m.name, to });
}
// Dropped duplicates whose name a keeper needs get a "(merged)" suffix.
const freeUp = [...remap.keys()]
  .map((id) => models.find((m) => m.id === id)!)
  .filter((m) => renames.some((r) => r.to === m.name))
  .map((m) => {
    let to = `${m.name} (merged)`;
    for (let i = 2; taken.has(to); i++) to = `${m.name} (merged ${i})`;
    taken.add(to);
    return { id: m.id, from: m.name, to };
  });

// ---- 3. references ---------------------------------------------------------
const mapIds = (ids: string[]) => [...new Set(ids.map((id) => remap.get(id) ?? id))];
const productFixes = products
  .filter((p) => (p.allocation as Alloc).modelIds!.some((id) => remap.has(id)))
  .map((p) => ({ p, next: { ...(p.allocation as Alloc), modelIds: mapIds((p.allocation as Alloc).modelIds!) } }));
const categoryFixes = categories
  .filter((c) => (c.defaultAllocation as Alloc).modelIds!.some((id) => remap.has(id)))
  .map((c) => ({
    c,
    next: { ...(c.defaultAllocation as Alloc), modelIds: mapIds((c.defaultAllocation as Alloc).modelIds!) },
  }));
const cartFixes = carts
  .filter((c) => (c.breakdown as Entry[]).some((e) => e?.modelId && remap.has(e.modelId)))
  .map((c) => {
    const merged: Entry[] = [];
    for (const e of c.breakdown as Entry[]) {
      const id = e?.modelId ? (remap.get(e.modelId) ?? e.modelId) : undefined;
      const same = id ? merged.find((x) => x.modelId === id) : undefined;
      if (same) same.qty = (same.qty ?? 0) + (e.qty ?? 0);
      else merged.push(id ? { ...e, modelId: id } : e);
    }
    return { c, next: merged };
  });

// ---- report + backup -------------------------------------------------------
const name = (id: string) => models.find((m) => m.id === id)?.name ?? id;
console.log(`merge ${remap.size} duplicate(s):`);
for (const [from, to] of remap) console.log(`  ${name(from)} → ${keepers.get(to) ?? name(to)}  (refs moved: ${refs.get(from) ?? 0})`);
console.log(`rename ${renames.length}:`);
for (const r of renames) console.log(`  ${r.from} → ${r.to}`);
if (freeUp.length) console.log(`free names: ${freeUp.map((r) => `${r.from} → ${r.to}`).join(", ")}`);
if (skipped.length) console.log(`skipped: ${skipped.join("; ")}`);
console.log(`products ${productFixes.length} · categories ${categoryFixes.length} · cart lines ${cartFixes.length}`);
for (const f of productFixes) console.log(`  product ${f.p.name}`);

const file = `.backups/device-models-tidy-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
writeFileSync(
  file,
  JSON.stringify(
    {
      models: models.filter((m) => remap.has(m.id) || renames.some((r) => r.id === m.id)),
      products: productFixes.map((f) => ({ id: f.p.id, allocation: f.p.allocation })),
      categories: categoryFixes.map((f) => ({ id: f.c.id, defaultAllocation: f.c.defaultAllocation })),
      carts: cartFixes.map((f) => ({ id: f.c.id, breakdown: f.c.breakdown })),
    },
    null,
    2,
  ),
);
console.log(`backup ${file}`);

if (!apply) {
  console.log("dry run — pass --apply to write");
} else {
  // References first, so nothing ever points at an inactive model.
  for (const f of productFixes) await prisma.product.update({ where: { id: f.p.id }, data: { allocation: f.next } });
  for (const f of categoryFixes) await prisma.category.update({ where: { id: f.c.id }, data: { defaultAllocation: f.next } });
  for (const f of cartFixes) await prisma.cartItem.update({ where: { id: f.c.id }, data: { breakdown: f.next as never } });
  for (const r of freeUp) await prisma.deviceModel.update({ where: { id: r.id }, data: { name: r.to } });
  for (const id of remap.keys()) await prisma.deviceModel.update({ where: { id }, data: { status: "INACTIVE" } });
  for (const r of renames) await prisma.deviceModel.update({ where: { id: r.id }, data: { name: r.to } });
  console.log("applied");
}
await prisma.$disconnect();
