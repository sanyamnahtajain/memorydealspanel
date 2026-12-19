import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";
import { offerGrantTag } from "@/lib/access-offer";
import { approveRequest, autoExtendOnOrder, computeCustomerPriceAccess, extendGrant, revokeGrant } from "./access";
import { logFollowUp } from "./access-board";
import {
  endOffer,
  getLiveOffer,
  getOfferPage,
  getOfferProgress,
  leftToday,
  openOffer,
  previewAudience,
  totalProgress,
} from "./access-offer";
import { cartSummaries } from "./cart-summary";
import { orderPayablePaise } from "./orders";
import { refreshShopSummaries } from "./shop-summary";

/** Price offers + shop summary + cart value against the local MongoDB. */

const DAY = 86_400_000;
const NOW = new Date();
const END = new Date(NOW.getTime() + 7 * DAY);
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
const staff: string[] = []; // Raghav, Neeraj; then one without permission
let preexistingLive: { id: string; openKey: string } | null = null;

beforeAll(async () => {
  for (const [name, permissions] of [["Raghav", ["customers.view"]], ["Neeraj", ["customers.view"]], ["Nobody", []]] as const) {
    const role = await prisma.role.create({ data: { name: `${name} ${TAG}`, permissions: [...permissions] } });
    const a = await prisma.admin.create({
      data: { name, email: `${name}-${TAG}@test.local`.toLowerCase(), passwordHash: "x", isActive: true, roleId: role.id },
    });
    staff.push(a.id);
  }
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
  await prisma.admin.deleteMany({ where: { id: { in: staff } } });
  await prisma.role.deleteMany({ where: { name: { endsWith: TAG } } });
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
  it("opens exactly the lapsed past buyers, shortens nobody, and runs one at a time", async () => {
    const preview = await previewAudience("PAST_BUYERS", NOW);
    expect(preview.sample.slice(0, 3)).toEqual([`Big ${TAG}`, `Mid ${TAG}`, `Small ${TAG}`]);
    const [never, all] = await Promise.all([previewAudience("NEVER_ORDERED", NOW), previewAudience("EVERYONE", NOW)]);
    expect(all.groupSize).toBe(preview.groupSize + never.groupSize);
    expect(all.sample.slice(0, preview.sample.length)).toEqual(preview.sample); // past buyers lead
    const input = { name: "Test offer", audience: "PAST_BUYERS" as const, endsAt: END, senderIds: staff.slice(0, 2), dailyTarget: 1 };
    // Someone who can't see customers can't be given a list of them.
    await expect(openOffer(ADMIN, { ...input, senderIds: [staff[2]] }, NOW)).rejects.toThrow("at least one person");
    // A double tap: one offer, one refusal, no shop opened twice.
    const both = await Promise.allSettled([openOffer(ADMIN, input, NOW), openOffer(ADMIN, input, NOW)]);
    const ok = both.filter((r) => r.status === "fulfilled");
    offers.push(...ok.map((r) => r.value.id));
    expect(ok).toHaveLength(1);
    expect(ok[0].value.shopCount).toBe(preview.shops);
    await expect(openOffer(ADMIN, input, NOW)).rejects.toThrow("still running");

    for (const id of [S.big, S.mid, S.small]) expect(await sees(id)).toBe(true);
    for (const id of [S.removed, S.blocked, S.never]) expect(await sees(id)).toBe(false);
    expect(await prisma.accessGrant.count({ where: { customerId: S.active } })).toBe(1); // untouched
    expect(await prisma.accessGrant.count({ where: { customerId: S.big, grantedBy: offerGrantTag(offers[0]) } })).toBe(1);
  });

  it("everyone gets their own list, up to the pace; contact and orders move shops on", async () => {
    const live = (await getLiveOffer())!;
    expect(live.senders.map((x) => x.name)).toEqual(["Raghav", "Neeraj"]);
    const look = async (list: number, tab: "today" | "waiting" | "messaged" | "ordered") => {
      const lists = await getOfferProgress(live);
      const rows = (await getOfferPage(live, lists, { list, tab, pageSize: 200 })).rows;
      return { p: lists[list], all: totalProgress(lists), left: leftToday(live, lists[list]), ids: rows.map((r) => r.customerId) };
    };
    // Dealt out one by one, biggest first: big → Raghav, mid → Neeraj, small → Raghav.
    expect(await look(0, "today")).toMatchObject({ left: 1, ids: [S.big] });
    expect(await look(1, "today")).toMatchObject({ left: 1, ids: [S.mid] });
    const [a, b] = [await look(0, "waiting"), await look(1, "waiting")];
    expect(a.ids.slice(0, 2)).toEqual([S.big, S.small]);
    expect(a.ids.filter((id) => b.ids.includes(id))).toEqual([]); // nobody on two lists
    expect(a.ids.length + b.ids.length).toBe(live.shopCount); // nobody missing

    await logFollowUp(ADMIN, { customerId: S.big, channel: "WHATSAPP", outcome: "MESSAGED" });
    expect(await look(0, "today")).toMatchObject({ left: 0, ids: [] }); // Raghav's pace is used up
    expect(await look(1, "today")).toMatchObject({ left: 1, ids: [S.mid] }); // Neeraj's isn't
    expect((await look(0, "messaged")).ids).toEqual([S.big]);
    await logFollowUp(ADMIN, { customerId: S.mid, channel: "CALL", outcome: "WILL_ORDER" });

    await order(S.big, 40_000, new Date(), { deliveryChargePaise: 1_000 });
    await autoExtendOnOrder(S.big);
    const o = await look(0, "ordered");
    expect(o.ids).toEqual([S.big]);
    expect(o.p).toMatchObject({ ordered: 1, orderValuePaise: 41_000, messaged: 0, contactedToday: 1 });
    expect(o.all).toMatchObject({ shops: live.shopCount, ordered: 1, messaged: 1, contactedToday: 2 });
    expect(o.all.waiting + o.all.messaged + o.all.ordered).toBe(o.all.shops);
  });

  it("ending early closes only what the offer opened; then a new one can start", async () => {
    await extendGrant(S.small, 5, ADMIN.adminId); // the team extended this one
    const { offer } = await endOffer(ADMIN, offers[0]);
    expect(offer.live).toBe(false);
    expect(await sees(S.big)).toBe(true); // ordered
    expect(await sees(S.small)).toBe(true); // extended by hand
    expect(await sees(S.mid)).toBe(false);
    expect(await status(S.mid)).toBe("EXPIRED");
    expect(await getLiveOffer()).toBeNull();
    await expect(endOffer(ADMIN, offers[0])).rejects.toThrow("already ended");

    const again = await openOffer(ADMIN, { name: "Second", audience: "NEVER_ORDERED", endsAt: END, senderIds: [staff[0]], dailyTarget: 25 });
    offers.push(again.id);
    expect(await sees(S.never)).toBe(true);
    expect(await sees(S.mid)).toBe(false);
  });
});
