/**
 * One spelling per phone brand on the DeviceModel master ("APPLE"/"IPHONE X"
 * → "Apple", "SAMSUNG" → "Samsung", watch sizes → "Smartwatch"), using the
 * same rules the picker reads with (src/lib/device-brands.ts).
 *
 * Only `brandName` changes — ids, names, product restrictions, carts and
 * orders are untouched. Writes a JSON backup of every row it would change.
 *
 *   npx tsx scripts/normalize-model-brands.mts          # dry run
 *   npx tsx scripts/normalize-model-brands.mts --apply  # write
 */
import { writeFileSync } from "node:fs";

import { prisma } from "../src/server/db";
import { modelBrand, OTHER_BRAND } from "../src/lib/device-brands";

const apply = process.argv.includes("--apply");
const rows = await prisma.deviceModel.findMany({ select: { id: true, name: true, brandName: true } });
const changes = rows
  .map((r) => ({ ...r, next: modelBrand(r) }))
  .filter((r) => r.next !== OTHER_BRAND && r.next !== r.brandName);

const file = `.backups/device-model-brands-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
writeFileSync(file, JSON.stringify(changes.map(({ id, name, brandName }) => ({ id, name, brandName })), null, 2));
console.log(`${changes.length} of ${rows.length} rows to relabel · backup ${file}`);
for (const c of changes) console.log(`  ${c.name}: ${c.brandName ?? "(none)"} → ${c.next}`);

if (apply) {
  for (const c of changes) {
    await prisma.deviceModel.update({ where: { id: c.id }, data: { brandName: c.next } });
  }
  console.log("applied");
} else console.log("dry run — pass --apply to write");
await prisma.$disconnect();
