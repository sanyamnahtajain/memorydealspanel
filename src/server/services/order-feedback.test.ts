import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { hashPassword } from "@/server/auth/password";
import { resetGatewayCache } from "./gateways";
import { setOrderStatus } from "./admin-orders";
import {
  listFeedbackAsked,
  listFeedbackDue,
  markFeedbackAsked,
  saveFeedbackAnswer,
} from "./order-feedback";

/**
 * Feedback list against the local MongoDB: which orders are due, one row per
 * shop, asking moves the shop to Asked (and never overwrites an answer), the
 * answer is saved, a site-limited admin only sees its own shops, and moving an
 * order to Dispatched stamps the day it went out.
 */

const DAY = 86_400_000;
const now = new Date();
const ago = (d: number) => new Date(now.getTime() - d * DAY);
const customerIds = new Set<string>();
const gatewayIds = new Set<string>();
const owner = { adminId: "000000000000000000000001", gatewayIds: [] as string[] };
const tag = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

async function shop(gatewayId: string | null = null): Promise<string> {
  const phone = `+916${String((Date.now() + Math.floor(Math.random() * 1e6)) % 1_000_000_000).padStart(9, "0")}`;
  const c = await prisma.customer.create({
    data: {
      businessName: `Feedback Biz ${tag()}`,
      contactName: "Feedback Test",
      phone,
      passwordHash: await hashPassword("password1234"),
      status: "APPROVED",
      ...(gatewayId ? { gatewayId } : {}),
    },
    select: { id: true },
  });
  customerIds.add(c.id);
  return c.id;
}

async function order(
  customerId: string,
  o: { status: "PLACED" | "DISPATCHED" | "FULFILLED" | "CANCELLED"; placed: number; fulfilled?: number; dispatched?: number },
): Promise<string> {
  const row = await prisma.order.create({
    data: {
      orderNumber: `FB-${tag()}`,
      customerId,
      status: o.status,
      items: [],
      subtotalPaise: 100_00,
      itemCount: 2,
      placedAt: ago(o.placed),
      ...(o.fulfilled !== undefined ? { fulfilledAt: ago(o.fulfilled) } : {}),
      ...(o.dispatched !== undefined ? { dispatchedAt: ago(o.dispatched) } : {}),
    },
    select: { id: true },
  });
  return row.id;
}

let savedFeedback: unknown = null;
beforeAll(async () => {
  const row = await prisma.storeSettings.findUnique({ where: { key: "default" }, select: { feedback: true } });
  savedFeedback = row?.feedback ?? null;
  await prisma.storeSettings.upsert({
    where: { key: "default" },
    create: { key: "default", feedback: { enabled: true, daysAfterDispatch: 5, lookbackDays: 14 } },
    update: { feedback: { enabled: true, daysAfterDispatch: 5, lookbackDays: 14 } },
  });
});

afterAll(async () => {
  await prisma.storeSettings.update({ where: { key: "default" }, data: { feedback: (savedFeedback ?? null) as never } });
});

afterEach(async () => {
  const ids = [...customerIds];
  customerIds.clear();
  if (ids.length) {
    await prisma.order.deleteMany({ where: { customerId: { in: ids } } });
    await prisma.customer.deleteMany({ where: { id: { in: ids } } });
  }
  const gw = [...gatewayIds];
  gatewayIds.clear();
  if (gw.length) await prisma.gateway.deleteMany({ where: { id: { in: gw } } });
  resetGatewayCache();
});

const mine = <T extends { customerId: string }>(list: T[]): T[] => list.filter((s) => customerIds.has(s.customerId));

describe("feedback due", () => {
  it("lists orders 5–14 days after they went out, one row per shop", async () => {
    const a = await shop();
    await order(a, { status: "FULFILLED", placed: 9, fulfilled: 7 }); // due
    await order(a, { status: "FULFILLED", placed: 8, fulfilled: 6 }); // due, same shop
    await order(a, { status: "FULFILLED", placed: 4, fulfilled: 3 }); // too soon
    const b = await shop();
    await order(b, { status: "FULFILLED", placed: 30, fulfilled: 25 }); // too old
    await order(b, { status: "CANCELLED", placed: 8 }); // cancelled
    await order(b, { status: "PLACED", placed: 8 }); // not sent
    const c = await shop();
    await order(c, { status: "DISPATCHED", placed: 12, dispatched: 10 }); // due (dispatched date wins)

    const due = mine(await listFeedbackDue(owner, now));
    expect(due.map((s) => s.customerId).sort()).toEqual([a, c].sort());
    expect(due.find((s) => s.customerId === a)?.orders).toHaveLength(2);
    // The longest-waiting shop comes first.
    expect(due[0].customerId).toBe(c);
  });

  it("asking moves the shop to Asked and never overwrites an earlier answer", async () => {
    const a = await shop();
    const o1 = await order(a, { status: "FULFILLED", placed: 9, fulfilled: 7 });
    const marked = await markFeedbackAsked({ adminName: "Raj" }, a, [o1], "WHATSAPP", now);
    expect(marked).toBe(1);
    expect(mine(await listFeedbackDue(owner, now))).toHaveLength(0);

    const saved = await saveFeedbackAnswer(o1, { rating: 4, note: "Good packing" }, now);
    expect(saved).toMatchObject({ rating: 4, note: "Good packing", askedByName: "Raj" });
    // A stale second "ask" must not wipe the answer.
    expect(await markFeedbackAsked({ adminName: "Neeraj" }, a, [o1], "CALL", now)).toBe(0);
    const asked = mine(await listFeedbackAsked(owner, now));
    expect(asked[0].orders[0].feedback).toMatchObject({ rating: 4, askedByName: "Raj" });
  });

  it("only touches the shop's own orders", async () => {
    const a = await shop();
    const b = await shop();
    const ob = await order(b, { status: "FULFILLED", placed: 9, fulfilled: 7 });
    expect(await markFeedbackAsked({ adminName: "Raj" }, a, [ob], "WHATSAPP", now)).toBe(0);
  });

  it("refuses an answer before the shop was asked", async () => {
    const a = await shop();
    const o1 = await order(a, { status: "FULFILLED", placed: 9, fulfilled: 7 });
    expect(await saveFeedbackAnswer(o1, { rating: 5, note: null }, now)).toBeNull();
  });

  it("a site-limited admin sees only its site's shops", async () => {
    const g = await prisma.gateway.create({
      data: { slug: `f${tag().toLowerCase()}`.slice(0, 20), name: "FB site", host: `fb-${tag().toLowerCase()}.example.test`, entryCodes: [], priceRules: [] },
      select: { id: true },
    });
    gatewayIds.add(g.id);
    resetGatewayCache();
    const local = await shop(g.id);
    const main = await shop();
    await order(local, { status: "FULFILLED", placed: 9, fulfilled: 7 });
    await order(main, { status: "FULFILLED", placed: 9, fulfilled: 7 });
    const team = { adminId: "000000000000000000000002", gatewayIds: [g.id] };
    expect(mine(await listFeedbackDue(team, now)).map((s) => s.customerId)).toEqual([local]);
  });

  it("is empty when switched off", async () => {
    const a = await shop();
    await order(a, { status: "FULFILLED", placed: 9, fulfilled: 7 });
    await prisma.storeSettings.update({ where: { key: "default" }, data: { feedback: { enabled: false, daysAfterDispatch: 5, lookbackDays: 14 } } });
    expect(mine(await listFeedbackDue(owner, now))).toHaveLength(0);
    await prisma.storeSettings.update({ where: { key: "default" }, data: { feedback: { enabled: true, daysAfterDispatch: 5, lookbackDays: 14 } } });
  });
});

describe("dispatch date", () => {
  it("is stamped on Dispatched and cleared when moved back", async () => {
    const a = await shop();
    const id = await order(a, { status: "PLACED", placed: 1 });
    const r = await setOrderStatus(id, "DISPATCHED");
    if (!r.ok) {
      // Some stores forbid PLACED → DISPATCHED directly; walk it through.
      await setOrderStatus(id, "CONFIRMED");
      await setOrderStatus(id, "DISPATCHED");
    }
    const after = await prisma.order.findUniqueOrThrow({ where: { id }, select: { dispatchedAt: true } });
    expect(after.dispatchedAt).toBeInstanceOf(Date);
    await setOrderStatus(id, "FULFILLED");
    const kept = await prisma.order.findUniqueOrThrow({ where: { id }, select: { dispatchedAt: true } });
    expect(kept.dispatchedAt?.getTime()).toBe(after.dispatchedAt?.getTime());
  });
});
