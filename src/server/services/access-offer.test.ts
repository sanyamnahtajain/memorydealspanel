import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";
import { offerGrantTag } from "@/lib/access-offer";
import { approveRequest, autoExtendOnOrder, computeCustomerPriceAccess, extendGrant, revokeGrant } from "./access";
import { logFollowUp } from "./access-board";
import {
  endOffer,
  getLiveOffer,
  getOffer,
  getOfferFeedback,
  getOfferPage,
  getOfferProgress,
  openNextShops,
  previewAudience,
  startOffer,
  updateOfferMessage,
} from "./access-offer";
import { cartSummaries } from "./cart-summary";
import { orderPayablePaise } from "./orders";
import { refreshShopSummaries } from "./shop-summary";

/** Price offers + shop summary + cart value against the local MongoDB. */

const DAY = 86_400_000;
const NOW = new Date();
const ADMIN = { adminId: "6a0000000000000000000001", name: "Raj" };
const TAG = `QOF${Date.now().toString(36)}`;
const made: string[] = [];
const offers: string[] = [];
let seq = 0;

async function shop(name: string, o: { status?: "APPROVED" | "EXPIRED" | "BLOCKED"; endsInDays: number; revoked?: boolean; orders?: number[] }) {
  const c = await prisma.customer.create({
    data: {
      businessName: `${name} ${TAG}`,
      contactName: name,
      phone: `+918${String(Date.now() % 1e7).padStart(7, "0")}${String(seq++).padStart(2, "0")}`,
      passwordHash: "x",
      status: o.status ?? "EXPIRED",
    },
  });
  made.push(c.id);
  await prisma.accessGrant.create({
    data: {
      customerId: c.id,
      grantedBy: "test",
      approvedAt: new Date(NOW.getTime() - 60 * DAY),
      expiresAt: new Date(NOW.getTime() + o.endsInDays * DAY),
      revokedAt: o.revoked ? NOW : null,
    },
  });
  for (const paise of o.orders ?? []) await order(c.id, paise, new Date(NOW.getTime() - 40 * DAY));
  await refreshShopSummaries([c.id]);
  return c.id;
}

const order = (customerId: string, subtotalPaise: number, placedAt: Date, extra: Record<string, unknown> = {}) =>
  prisma.order.create({
    data: { orderNumber: `${TAG}-${seq++}`, customerId, status: "PLACED", itemCount: 1, subtotalPaise, items: [], placedAt, ...extra },
  });

const status = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).status;
const sees = async (id: string) => (await status(id)) === "APPROVED" && (await computeCustomerPriceAccess(id, new Date()));

const S: Record<string, string> = {};
let preexistingLive: { id: string; openKey: string } | null = null;

beforeAll(async () => {
  // Park a dev offer that happens to be running, and put it back afterwards.
  preexistingLive = await prisma.accessOffer.findUnique({ where: { openKey: "live" }, select: { id: true, openKey: true } });
  if (preexistingLive) await prisma.accessOffer.update({ where: { id: preexistingLive.id }, data: { openKey: preexistingLive.id } });
  // Values far above any dev data, so these lead the biggest-first order.
  S.big = await shop("Big", { endsInDays: -30, orders: [1_900_000_000, 1_900_000_000] });
  S.mid = await shop("Mid", { endsInDays: -5, orders: [1_800_000_000] });
  S.small = await shop("Small", { endsInDays: -5, orders: [1_700_000_000] });
  S.active = await shop("Active", { status: "APPROVED", endsInDays: 3, orders: [1_600_000_000] });
  S.removed = await shop("Removed", { endsInDays: 10, revoked: true, orders: [1_600_000_000] });
  S.blocked = await shop("Blocked", { status: "BLOCKED", endsInDays: -5, orders: [1_600_000_000] });
  S.never = await shop("Never", { endsInDays: -1 });
});

afterAll(async () => {
  // Undo the offers for dev shops they swept in, then remove the test shops.
  const touched = await prisma.accessOfferShop.findMany({ where: { offerId: { in: offers } }, select: { customerId: true } });
  await prisma.accessGrant.deleteMany({ where: { grantedBy: { in: offers.map(offerGrantTag) } } });
  await prisma.accessOfferShop.deleteMany({ where: { offerId: { in: offers } } });
  await prisma.accessOffer.deleteMany({ where: { id: { in: offers } } });
  await prisma.customerFollowUp.deleteMany({ where: { customerId: { in: made } } });
  await prisma.cartItem.deleteMany({ where: { customerId: { in: made } } });
  await prisma.order.deleteMany({ where: { customerId: { in: made } } });
  await prisma.accessGrant.deleteMany({ where: { customerId: { in: made } } });
  await prisma.customer.deleteMany({ where: { id: { in: made } } });
  await refreshShopSummaries(touched.map((t) => t.customerId));
  if (preexistingLive) await prisma.accessOffer.update({ where: { id: preexistingLive.id }, data: { openKey: "live" } });
});

describe("shop summary", () => {
  it("follows approve, extend and remove, and totals like the bill", async () => {
    const id = await shop("Summary", { endsInDays: -5 });
    const read = () => prisma.customer.findUniqueOrThrow({ where: { id } });
    await order(id, 100_000, NOW, { grandTotalPaise: 118_000, deliveryChargePaise: 5_000 });
    await order(id, 50_000, new Date(NOW.getTime() - DAY));
    await order(id, 900_000, NOW, { status: "CANCELLED" });
    await approveRequest(id, { expiresInDays: 10, grantedBy: ADMIN.adminId });
    const rows = await prisma.order.findMany({ where: { customerId: id, status: { not: "CANCELLED" } } });
    const a = await read();
    expect(a).toMatchObject({ ordersTotal: 2, ordersValuePaise: rows.reduce((n, o) => n + orderPayablePaise(o), 0) });
    expect(a.ordersValuePaise).toBe(173_000);
    expect(a.lastOrderAt).toEqual(NOW);
    const before = a.accessEndsAt!.getTime();
    await extendGrant(id, 30, ADMIN.adminId);
    expect((await read()).accessEndsAt!.getTime() - before).toBe(30 * DAY);
    await revokeGrant(id);
    expect((await read()).accessEndsAt).toBeNull();
    await refreshShopSummaries(["not-an-id"]); // never throws
  });
});

describe("cart value", () => {
  it("adds today's prices; skips products that can't be bought; empty = absent", async () => {
    const [p, off] = await Promise.all([
      prisma.product.findFirstOrThrow({ where: { status: "ACTIVE", deletedAt: null, hasVariants: false } }),
      prisma.product.findFirst({ where: { NOT: { status: "ACTIVE" } } }),
    ]);
    await prisma.cartItem.create({ data: { customerId: S.big, productId: p.id, variantId: null, quantity: 7 } });
    if (off) await prisma.cartItem.create({ data: { customerId: S.big, productId: off.id, variantId: null, quantity: 3 } });
    const got = await cartSummaries([S.big, S.mid, "not-an-id"]);
    expect(got.get(S.big)).toMatchObject({ lines: 1, valuePaise: p.price * 7 });
    expect(got.has(S.mid)).toBe(false);
  });
});

describe("a price offer, start to finish", () => {
  const day = (n: number) => new Date(NOW.getTime() + n * DAY);
  const input = { name: "Test offer", audience: "PAST_BUYERS" as const, message: "Hello {name}, prices are open", dailyTarget: 2, daysEach: 7 };
  const look = async (tab: "today" | "earlier" | "ordered" | "waiting", at = NOW) => {
    const o = (await getOffer(offers[0], at))!;
    const p = await getOfferProgress(o, at);
    const page = await getOfferPage(o, p, { tab, pageSize: 200 }, at);
    const ids = page.rows.map((r) => r.customerId);
    expect(ids).toHaveLength(p[tab]); // a tab's count is always its list
    return { p, ids, steps: page.steps };
  };

  it("day one opens only the biggest lapsed past buyers, and one offer runs at a time", async () => {
    const [past, never, all] = await Promise.all((["PAST_BUYERS", "NEVER_ORDERED", "EVERYONE"] as const).map((a) => previewAudience(a, NOW)));
    expect(past.sample.slice(0, 3)).toEqual([`Big ${TAG}`, `Mid ${TAG}`, `Small ${TAG}`]);
    expect(all.shops).toBe(past.shops + never.shops);

    // A double tap: one offer, one refusal, no shop opened twice.
    const both = await Promise.allSettled([startOffer(ADMIN, input, NOW), startOffer(ADMIN, input, NOW)]);
    const ok = both.filter((r) => r.status === "fulfilled");
    offers.push(...ok.map((r) => r.value.offer.id));
    expect(ok).toHaveLength(1);
    expect(ok[0].value.opened).toBe(2);
    await expect(startOffer(ADMIN, input, NOW)).rejects.toThrow("still running");

    for (const id of [S.big, S.mid]) expect(await sees(id)).toBe(true);
    for (const id of [S.small, S.removed, S.blocked, S.never]) expect(await sees(id)).toBe(false);
    expect(await prisma.accessGrant.count({ where: { customerId: S.active } })).toBe(1); // untouched
    const t = await look("today");
    expect(t.ids).toEqual([S.big, S.mid]);
    expect((await look("waiting")).ids[0]).toBe(S.small);
    expect(t.p.waiting).toBe(past.shops - 2);
  });

  it("a day's shops open once, even when two people tap together", async () => {
    await expect(openNextShops(offers[0], NOW)).rejects.toThrow("already open");
    const both = await Promise.allSettled([openNextShops(offers[0], day(1)), openNextShops(offers[0], day(1))]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rows = await prisma.accessOfferShop.findMany({ where: { offerId: offers[0] } });
    expect(new Set(rows.map((r) => r.customerId)).size).toBe(rows.length);
    const closes = new Map(rows.map((r) => [r.customerId, r.closesAt.getTime()]));
    expect(closes.get(S.small)! - closes.get(S.big)!).toBe(DAY); // each batch has its own 7 days
    expect((await look("today", day(1))).ids[0]).toBe(S.small);
    expect((await look("earlier", day(1))).ids).toEqual([S.big, S.mid]); // yesterday's are out of "Today"
  });

  it("ticks each step, counts orders inside the shop's own days, and collects what shops say", async () => {
    const touch = (customerId: string, channel: "WHATSAPP" | "CALL" | "GROUP", note?: string) =>
      logFollowUp(ADMIN, { customerId, channel, outcome: channel === "CALL" ? "OTHER" : "MESSAGED", note }, new Date(NOW.getTime() + 60_000));
    await updateOfferMessage(offers[0], "Namaste {name}, prices khul gaye");
    expect((await getOffer(offers[0]))!.message).toContain("Namaste");
    await touch(S.big, "WHATSAPP");
    await touch(S.big, "CALL", "Price is high. Wants black colour");
    await touch(S.mid, "CALL", "Price is high");
    const e = await look("earlier", day(1));
    expect([...e.steps![S.big]].sort()).toEqual(["CALL", "WHATSAPP"]);
    expect(e.steps![S.mid]).toEqual(["CALL"]);

    const f = await getOfferFeedback((await getOffer(offers[0]))!);
    expect(f.topics).toEqual([{ label: "Price is high", shops: 2 }]);
    expect(f.total).toBe(2);

    await order(S.mid, 70_000, new Date(NOW.getTime() - 60_000)); // just before opening: not the offer's doing
    await order(S.big, 40_000, new Date(NOW.getTime() + 120_000), { deliveryChargePaise: 1_000 });
    await autoExtendOnOrder(S.big);
    const o = await look("ordered", day(1));
    expect(o.ids).toEqual([S.big]);
    expect(o.p).toMatchObject({ ordered: 1, orderValuePaise: 41_000 });
    expect(o.p.today + o.p.earlier + o.p.ordered).toBe(o.p.opened);
  });

  it("ending closes only what the offer opened; then a new one can start", async () => {
    await extendGrant(S.small, 5, ADMIN.adminId); // the team extended this one
    const { offer } = await endOffer(ADMIN, offers[0]);
    expect(offer.live).toBe(false);
    expect(await sees(S.big)).toBe(true); // ordered
    expect(await sees(S.small)).toBe(true); // extended by hand
    expect(await sees(S.mid)).toBe(false);
    expect(await status(S.mid)).toBe("EXPIRED");
    expect(await getLiveOffer()).toBeNull();
    await expect(endOffer(ADMIN, offers[0])).rejects.toThrow("already ended");
    await expect(openNextShops(offers[0])).rejects.toThrow("already ended");
    await expect(updateOfferMessage(offers[0], "Too late now")).rejects.toThrow("already ended");

    const again = await startOffer(ADMIN, { ...input, name: "Second", audience: "NEVER_ORDERED" });
    offers.push(again.offer.id);
    expect(await sees(S.mid)).toBe(false);
  });
});
