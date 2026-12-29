import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { updateOwnShopNames } from "./customer-names";

/** A shop editing its own names (Account › Edit details) against the local MongoDB. */
const ids: string[] = [];

async function shop(name: string) {
  const c = await prisma.customer.create({
    data: {
      businessName: name,
      contactName: "Old Owner",
      phone: `+9176${String(Date.now() + Math.floor(Math.random() * 1e6)).slice(-8)}`,
      passwordHash: "x".repeat(60),
      status: "APPROVED",
    },
  });
  ids.push(c.id);
  return c.id;
}

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { entityId: { in: ids }, action: "customer.names.update" } });
  await prisma.customer.deleteMany({ where: { id: { in: ids } } });
});

describe("updateOwnShopNames", () => {
  it("changes only the given shop's names, trimmed, and audits it", async () => {
    const mine = await shop("Old Shop");
    const other = await shop("Other Shop");
    const res = await updateOwnShopNames(mine, { businessName: "  New Shop Name ", contactName: " Ravi Kumar " });
    expect(res).toEqual({ ok: true, businessName: "New Shop Name", contactName: "Ravi Kumar" });
    const after = await prisma.customer.findUniqueOrThrow({ where: { id: mine }, select: { businessName: true, contactName: true } });
    expect(after).toEqual({ businessName: "New Shop Name", contactName: "Ravi Kumar" });
    const untouched = await prisma.customer.findUniqueOrThrow({ where: { id: other }, select: { businessName: true } });
    expect(untouched.businessName).toBe("Other Shop");
    const audit = await prisma.auditLog.findFirst({ where: { entityId: mine, action: "customer.names.update" } });
    expect(audit?.actorType).toBe("customer");
  });

  it("refuses names that are too short or too long and changes nothing", async () => {
    const mine = await shop("Keep Me");
    expect((await updateOwnShopNames(mine, { businessName: "A", contactName: "Ravi" })).ok).toBe(false);
    expect((await updateOwnShopNames(mine, { businessName: "Good Shop", contactName: "x".repeat(81) })).ok).toBe(false);
    expect((await updateOwnShopNames(mine, { businessName: "Good Shop" })).ok).toBe(false);
    const after = await prisma.customer.findUniqueOrThrow({ where: { id: mine }, select: { businessName: true } });
    expect(after.businessName).toBe("Keep Me");
  });

  it("refreshes the stored shop summary after a rename", async () => {
    const mine = await shop("Summary Shop");
    await updateOwnShopNames(mine, { businessName: "Renamed Summary Shop", contactName: "Ravi Kumar" });
    const after = await prisma.customer.findUniqueOrThrow({ where: { id: mine }, select: { businessName: true, summaryVersion: true } });
    expect(after.businessName).toBe("Renamed Summary Shop");
    expect(after.summaryVersion).toBeGreaterThan(0);
  });

  it("reports a missing account", async () => {
    expect((await updateOwnShopNames("65a1b2c3d4e5f60718293a4b", { businessName: "Good Shop", contactName: "Ravi" })).ok).toBe(false);
  });
});
