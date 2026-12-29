import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { resetGatewayCache } from "./gateways";
import { findShopsByPhone, listAreaShopsOnMainSite, listShopsOnSite, moveShopsToSite } from "./gateway-moves";

/** Moving shops between sites against the local MongoDB (Settings › Sites › <site>). */
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const ids: string[] = [];
let gatewayId = "";

async function shop(city: string, phone: string, gw: string | null = null) {
  const c = await prisma.customer.create({
    data: { businessName: `Move ${tag}`, contactName: "Test", phone, passwordHash: "x", city, status: "APPROVED", ...(gw ? { gatewayId: gw } : {}) },
  });
  ids.push(c.id);
  return c.id;
}

afterAll(async () => {
  await prisma.customer.deleteMany({ where: { id: { in: ids } } });
  if (gatewayId) await prisma.gateway.delete({ where: { id: gatewayId } }).catch(() => {});
  resetGatewayCache();
});

describe("gateway moves", () => {
  it("lists area shops on the main site (old shops without the field too), moves them and back", async () => {
    const g = await prisma.gateway.create({ data: { slug: `t${tag}`, name: "Testabad", host: `t${tag}.example.test`, localCities: ["Testabad"] } });
    gatewayId = g.id;
    resetGatewayCache();
    const n = String(Date.now()).slice(-8);
    const a = await shop("Testabad", `+9190${n}`);
    const b = await shop("Delhi", `+9191${n}`);

    const area = await listAreaShopsOnMainSite(g.id);
    expect(area.map((r) => r.id)).toContain(a);
    expect(area.map((r) => r.id)).not.toContain(b);

    // A Delhi number is still found by mobile, whatever the format typed.
    const hit = await findShopsByPhone(`91${n.slice(0, 0)}91 ${n}`);
    expect(hit.map((r) => r.id)).toContain(b);
    expect(await findShopsByPhone("123")).toEqual([]);

    expect((await moveShopsToSite([a, b], g.id)).moved).toBe(2);
    expect((await moveShopsToSite([a, b], g.id)).moved).toBe(0); // already there: nothing changes
    expect((await listShopsOnSite(g.id)).map((r) => r.id).sort()).toEqual([a, b].sort());

    expect((await moveShopsToSite([b], null)).moved).toBe(1);
    const back = await prisma.customer.findUniqueOrThrow({ where: { id: b }, select: { gatewayId: true } });
    expect(back.gatewayId).toBeNull();
  });

  it("refuses a site that does not exist", async () => {
    await expect(moveShopsToSite([ids[0]], "65a1b2c3d4e5f60718293a4b")).rejects.toThrow();
  });
});
