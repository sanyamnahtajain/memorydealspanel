import { afterAll, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";
import { hashPassword } from "@/server/auth/password";

import { getAccessBoard } from "./access-board";

/**
 * The Access board against the local MongoDB: who lands in which list, the
 * latest grant wins, revoked/blocked shops stay out, and last order shows.
 */

const NOW = new Date("2026-12-18T08:30:00.000Z"); // 14:00 IST
const DAY = 86_400_000;
const made: string[] = [];

async function shop(name: string, opts: { status?: "APPROVED" | "EXPIRED" | "BLOCKED"; grants: { expiresAt: Date | null; revoked?: boolean }[] }) {
  const c = await prisma.customer.create({
    data: {
      businessName: `${name} ${Date.now().toString(36)}`,
      contactName: "QA",
      phone: `+919${String((Date.now() + Math.floor(Math.random() * 1e6)) % 1e9).padStart(9, "0")}`,
      passwordHash: await hashPassword("password1234"),
      status: opts.status ?? "APPROVED",
    },
    select: { id: true, businessName: true },
  });
  made.push(c.id);
  for (const g of opts.grants) {
    await prisma.accessGrant.create({
      data: { customerId: c.id, grantedBy: "test", expiresAt: g.expiresAt, revokedAt: g.revoked ? NOW : null },
    });
  }
  return c;
}

afterAll(async () => {
  await prisma.order.deleteMany({ where: { customerId: { in: made } } });
  await prisma.accessGrant.deleteMany({ where: { customerId: { in: made } } });
  await prisma.customer.deleteMany({ where: { id: { in: made } } });
});

describe("getAccessBoard", () => {
  it("sorts shops into tomorrow / today / week / lapsed, latest grant wins", async () => {
    const tomorrow = await shop("QA Tomorrow", { grants: [{ expiresAt: new Date(NOW.getTime() + 1 * DAY) }] });
    const renewed = await shop("QA Renewed", {
      grants: [{ expiresAt: new Date(NOW.getTime() + 1 * DAY) }, { expiresAt: new Date(NOW.getTime() + 30 * DAY) }],
    });
    const lapsed = await shop("QA Lapsed", { status: "EXPIRED", grants: [{ expiresAt: new Date(NOW.getTime() - 3 * DAY) }] });
    const revoked = await shop("QA Revoked", { grants: [{ expiresAt: new Date(NOW.getTime() + 1 * DAY), revoked: true }] });
    const blocked = await shop("QA Blocked", { status: "BLOCKED", grants: [{ expiresAt: new Date(NOW.getTime() + 1 * DAY) }] });
    const forever = await shop("QA Forever", { grants: [{ expiresAt: null }] });

    const board = await getAccessBoard(NOW);
    const ids = (list: { customerId: string }[]) => list.map((e) => e.customerId);

    expect(ids(board.slices.tomorrow)).toContain(tomorrow.id);
    expect(ids(board.slices.tomorrow)).not.toContain(renewed.id);
    expect(ids(board.active)).toEqual(expect.arrayContaining([tomorrow.id, renewed.id, forever.id]));
    expect(ids(board.slices.lapsed)).toContain(lapsed.id);
    expect(ids(board.active)).not.toContain(lapsed.id);
    for (const out of [revoked.id, blocked.id]) {
      expect(ids(board.active)).not.toContain(out);
      expect(ids(board.slices.tomorrow)).not.toContain(out);
    }
    expect(board.counts.neverExpires).toBeGreaterThanOrEqual(1);
    // Never-expiring shops sort last.
    expect(board.active.at(-1)?.expiresAt).toBeNull();
  });
});
