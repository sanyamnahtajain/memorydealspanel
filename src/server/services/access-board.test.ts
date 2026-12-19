import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import {
  getAccessBoardCounts,
  getAccessBoardPage,
  getEndingSoonSummary,
  latestFollowUps,
  listFollowUps,
  logFollowUp,
} from "./access-board";
import { refreshShopSummaries } from "./shop-summary";

/**
 * The Shop access board against the local MongoDB. Every shop here carries a
 * unique TAG in its name and the tests search by it, so the real dev data in
 * the DB never shifts the expectations.
 */

const NOW = new Date("2026-12-18T08:30:00.000Z"); // 14:00 IST
const DAY = 86_400_000;
const TAG = `QAB${Date.now().toString(36)}`;
const made: string[] = [];
const ADMIN = { adminId: "6a0000000000000000000001", name: "Raj" };
let seq = 0;

type Status = "APPROVED" | "EXPIRED" | "BLOCKED" | "REJECTED";

async function shop(
  name: string,
  opts: { status?: Status; phone?: string; grants: { endsInDays: number | null; revoked?: boolean }[] },
) {
  const c = await prisma.customer.create({
    data: {
      businessName: `${name} ${TAG}`,
      contactName: `${name} owner`,
      city: "Testpur",
      phone: opts.phone ?? `+919${String(700000000 + seq++).padStart(9, "0")}`,
      passwordHash: "x",
      status: opts.status ?? "APPROVED",
    },
    select: { id: true },
  });
  made.push(c.id);
  for (const g of opts.grants) {
    await prisma.accessGrant.create({
      data: {
        customerId: c.id,
        grantedBy: "test",
        expiresAt: g.endsInDays === null ? null : new Date(NOW.getTime() + g.endsInDays * DAY),
        revokedAt: g.revoked ? new Date(NOW.getTime() - DAY) : null,
      },
    });
  }
  return c.id;
}

async function order(customerId: string, paise: number, status: "PLACED" | "CANCELLED" = "PLACED", daysAgo = 40) {
  await prisma.order.create({
    data: {
      orderNumber: `QA-AB-${TAG}-${seq++}`,
      customerId,
      status,
      itemCount: 1,
      subtotalPaise: paise,
      items: [],
      placedAt: new Date(NOW.getTime() - daysAgo * DAY),
    },
  });
}

const ids = (rows: { customerId: string }[]) => rows.map((r) => r.customerId);
const page = (view: Parameters<typeof getAccessBoardPage>[0]["view"], extra: Record<string, unknown> = {}) =>
  getAccessBoardPage({ view, search: TAG, ...extra }, NOW);

const S: Record<string, string> = {};

beforeAll(async () => {
  S.today = await shop("Today", { grants: [{ endsInDays: 0.3 }] }); // 21:12 IST today
  S.tomorrow = await shop("Tomorrow", { grants: [{ endsInDays: 1 }] });
  S.renewed = await shop("Renewed", { grants: [{ endsInDays: 1 }, { endsInDays: 30 }] });
  S.week = await shop("Week", { grants: [{ endsInDays: 4 }] });
  S.forever = await shop("Forever", { grants: [{ endsInDays: null }] });
  S.lapsed = await shop("Lapsed", { status: "EXPIRED", grants: [{ endsInDays: -3 }] });
  S.lapsedBuyer = await shop("LapsedBuyer", { status: "EXPIRED", grants: [{ endsInDays: -2 }] });
  S.oldBuyer = await shop("OldBuyer", { status: "EXPIRED", grants: [{ endsInDays: -60 }] });
  S.removed = await shop("Removed", { status: "EXPIRED", grants: [{ endsInDays: 10, revoked: true }] });
  S.blocked = await shop("Blocked", { status: "BLOCKED", grants: [{ endsInDays: 1 }] });
  S.noPhone = await shop("NoPhone", { phone: "12", grants: [{ endsInDays: 1 }] });

  await order(S.lapsedBuyer, 300_000);
  await order(S.lapsedBuyer, 900_000, "CANCELLED");
  await order(S.oldBuyer, 500_000);
  await order(S.oldBuyer, 600_000);
  await order(S.removed, 999_000);
  await order(S.tomorrow, 100_000, "PLACED", 5);
});

afterAll(async () => {
  await prisma.customerFollowUp.deleteMany({ where: { customerId: { in: made } } });
  await prisma.accessRequest.deleteMany({ where: { customerId: { in: made } } });
  await prisma.order.deleteMany({ where: { customerId: { in: made } } });
  await prisma.accessGrant.deleteMany({ where: { customerId: { in: made } } });
  await prisma.customer.deleteMany({ where: { id: { in: made } } });
});

describe("getAccessBoardPage — who lands where", () => {
  it("today / tomorrow / this week by IST calendar day; a renewal moves a shop out", async () => {
    expect(ids((await page("today")).rows)).toEqual([S.today]);
    const tomorrow = ids((await page("tomorrow")).rows);
    expect(tomorrow).toEqual(expect.arrayContaining([S.tomorrow, S.noPhone]));
    expect(tomorrow).not.toContain(S.renewed);
    expect(ids((await page("week")).rows)).toEqual([S.week]);
  });

  it("removed-on-purpose and blocked shops are never listed", async () => {
    for (const v of ["today", "tomorrow", "week", "lapsed", "winback", "active"] as const) {
      const got = ids((await page(v)).rows);
      expect(got).not.toContain(S.removed);
      expect(got).not.toContain(S.blocked);
    }
  });

  it("active = everyone who can see prices, soonest end first, never-expiring last", async () => {
    const rows = (await page("active")).rows;
    expect(ids(rows)).toEqual(expect.arrayContaining([S.today, S.tomorrow, S.renewed, S.week, S.forever]));
    expect(ids(rows)).not.toContain(S.lapsed);
    expect(rows[0].customerId).toBe(S.today);
    expect(rows.at(-1)).toMatchObject({ customerId: S.forever, expiresAt: null });
  });

  it("recently lapsed vs win back: win back needs a real order and sorts by past value", async () => {
    const lapsed = ids((await page("lapsed")).rows);
    expect(lapsed).toEqual(expect.arrayContaining([S.lapsed, S.lapsedBuyer]));
    expect(lapsed).not.toContain(S.oldBuyer); // ended 60 days ago

    const winback = (await page("winback")).rows;
    expect(ids(winback)).toEqual([S.oldBuyer, S.lapsedBuyer]); // ₹11k before ₹3k; never-ordered shop out
    expect(winback[0]).toMatchObject({ ordersTotal: 2, valueTotalPaise: 1_100_000 });
    expect(winback[1]).toMatchObject({ ordersTotal: 1, valueTotalPaise: 300_000 }); // cancelled order ignored
  });

  it("rows carry order stats, a usable phone or null, and the end date", async () => {
    const rows = (await page("tomorrow")).rows;
    const t = rows.find((r) => r.customerId === S.tomorrow)!;
    expect(t).toMatchObject({ ordersTotal: 1, orders30: 1, valueTotalPaise: 100_000 });
    expect(t.phone).not.toBeNull();
    expect(rows.find((r) => r.customerId === S.noPhone)!.phone).toBeNull();
  });

  it("search by phone digits, and pages", async () => {
    const one = await getAccessBoardPage({ view: "active", search: TAG, page: 2, pageSize: 2 }, NOW);
    expect(one.rows).toHaveLength(2);
    expect(one.total).toBeGreaterThanOrEqual(5);
    expect(one.pageCount).toBe(Math.ceil(one.total / 2));
    const phone = (await prisma.customer.findUnique({ where: { id: S.week }, select: { phone: true } }))!.phone;
    const byPhone = await getAccessBoardPage({ view: "week", search: phone.slice(-7) }, NOW);
    expect(ids(byPhone.rows)).toContain(S.week);
  });

  it("flags a waiting renewal request", async () => {
    await prisma.accessRequest.create({ data: { customerId: S.lapsed, status: "SNOOZED" } });
    const row = (await page("lapsed")).rows.find((r) => r.customerId === S.lapsed)!;
    expect(row.renewalRequested).toBe(true);
  });
});

describe("follow-ups", () => {
  it("a call with a call-back date shows on the row and in 'due' on that day", async () => {
    await logFollowUp(ADMIN, { customerId: S.week, channel: "CALL", outcome: "CALL_BACK", note: "After Monday", nextAt: new Date(NOW.getTime() + 2 * DAY) }, NOW);
    let row = (await page("week")).rows.find((r) => r.customerId === S.week)!;
    expect(row.lastFollowUp).toMatchObject({ channel: "CALL", outcome: "CALL_BACK", adminName: "Raj", note: "After Monday" });
    expect(row.followUpCount).toBe(1);
    expect(ids((await page("due")).rows)).not.toContain(S.week); // not due yet

    const later = new Date(NOW.getTime() + 2 * DAY + 3_600_000);
    expect(ids((await getAccessBoardPage({ view: "due", search: TAG }, later)).rows)).toContain(S.week);

    // A WhatsApp reminder doesn't cancel the planned call-back…
    await logFollowUp(ADMIN, { customerId: S.week, channel: "WHATSAPP", outcome: "MESSAGED" }, NOW);
    row = (await page("week")).rows.find((r) => r.customerId === S.week)!;
    expect(row.lastFollowUp?.channel).toBe("WHATSAPP");
    expect(row.nextFollowUpAt).not.toBeNull();
    expect(row.followUpCount).toBe(2);

    // …a call that settles it does.
    await logFollowUp(ADMIN, { customerId: S.week, channel: "CALL", outcome: "WILL_ORDER" }, NOW);
    row = (await page("week")).rows.find((r) => r.customerId === S.week)!;
    expect(row.nextFollowUpAt).toBeNull();
    expect(ids((await getAccessBoardPage({ view: "due", search: TAG }, later)).rows)).not.toContain(S.week);
  });

  it("'Not contacted' hides shops the team reached in the last 7 days", async () => {
    await logFollowUp(ADMIN, { customerId: S.tomorrow, channel: "WHATSAPP", outcome: "MESSAGED" }, NOW);
    const notContacted = ids((await page("tomorrow", { contact: "not-contacted" })).rows);
    expect(notContacted).not.toContain(S.tomorrow);
    expect(notContacted).toContain(S.noPhone);
    // Eight days later the shop counts as not contacted again.
    const later = new Date(NOW.getTime() + 8 * DAY);
    const again = await getAccessBoardPage({ view: "active", search: TAG, contact: "not-contacted" }, later);
    expect(ids(again.rows)).not.toContain(S.tomorrow); // its access has ended by then…
    expect(ids((await getAccessBoardPage({ view: "lapsed", search: TAG, contact: "not-contacted" }, later)).rows)).toContain(S.tomorrow);
  });
});

describe("getAccessBoardCounts", () => {
  it("each tab count equals that list's total", async () => {
    const counts = await getAccessBoardCounts(NOW);
    for (const v of ["today", "tomorrow", "week", "due", "winback", "lapsed", "active"] as const) {
      const all = await getAccessBoardPage({ view: v, pageSize: 1 }, NOW);
      expect(counts[v]).toBe(all.total);
    }
  });
});

describe("follow-up history stays exact at any size", () => {
  it("a quiet shop's latest follow-up is found next to a very chatty one", async () => {
    const chatty = await shop("Chatty", { grants: [{ endsInDays: 20 }] });
    const quiet = await shop("Quiet", { grants: [{ endsInDays: 20 }] });
    await logFollowUp(ADMIN, { customerId: quiet, channel: "CALL", outcome: "WILL_ORDER", note: "Monday" }, new Date(NOW.getTime() - 5 * DAY));
    await prisma.customerFollowUp.createMany({
      data: Array.from({ length: 30 }, (_, i) => ({
        customerId: chatty,
        adminId: ADMIN.adminId,
        adminName: "Raj",
        channel: "CALL" as const,
        outcome: "NO_ANSWER" as const,
        createdAt: new Date(NOW.getTime() - i * 60_000),
      })),
    });
    const got = await latestFollowUps([chatty, quiet]);
    expect(got.get(chatty)).toMatchObject({ count: 30, latest: { outcome: "NO_ANSWER", at: NOW.toISOString() } });
    expect(got.get(quiet)).toMatchObject({ count: 1, latest: { outcome: "WILL_ORDER", note: "Monday" } });
    expect(await latestFollowUps([])).toEqual(new Map());
    // A malformed id never throws (Requests/Customers load this per row).
    expect((await latestFollowUps(["not-an-id", quiet])).get(quiet)?.count).toBe(1);
  });
});

describe("WhatsApp double taps", () => {
  it("the same person's repeat tap within minutes is one reminder; others still log", async () => {
    const id = await shop("DoubleTap", { grants: [{ endsInDays: 20 }] });
    const t0 = new Date(NOW.getTime() - 60 * 60_000);
    const first = await logFollowUp(ADMIN, { customerId: id, channel: "WHATSAPP", outcome: "MESSAGED" }, t0);
    const again = await logFollowUp(ADMIN, { customerId: id, channel: "WHATSAPP", outcome: "MESSAGED" }, new Date(t0.getTime() + 3 * 60_000));
    expect(again.at).toBe(first.at);
    expect(await listFollowUps(id)).toHaveLength(1);

    // A different person, or the same person much later, is a new reminder.
    await logFollowUp({ adminId: "6a0000000000000000000002", name: "Neeraj" }, { customerId: id, channel: "WHATSAPP", outcome: "MESSAGED" }, new Date(t0.getTime() + 4 * 60_000));
    await logFollowUp(ADMIN, { customerId: id, channel: "WHATSAPP", outcome: "MESSAGED" }, new Date(t0.getTime() + 30 * 60_000));
    // A call is never swallowed.
    await logFollowUp(ADMIN, { customerId: id, channel: "CALL", outcome: "NO_ANSWER" }, new Date(t0.getTime() + 31 * 60_000));
    expect(await listFollowUps(id)).toHaveLength(4);
  });
});

describe("getEndingSoonSummary (dashboard) counts like Shop access", () => {
  it("per shop, after renewals, never blocked or removed; totals match the board", async () => {
    const [summary, counts] = await Promise.all([getEndingSoonSummary(NOW, 50), getAccessBoardCounts(NOW)]);
    expect(summary.total).toBe(counts.today + counts.tomorrow + counts.week);
    expect(summary.due).toBe(counts.due);
    const got = summary.rows.map((r) => r.customerId);
    expect(got).toEqual(expect.arrayContaining([S.today, S.tomorrow, S.week]));
    for (const out of [S.renewed, S.blocked, S.removed, S.forever, S.lapsed]) expect(got).not.toContain(out);
    expect(new Set(got).size).toBe(got.length); // one row per shop
    const times = summary.rows.map((r) => Date.parse(r.expiresAt));
    expect([...times].sort((a, b) => a - b)).toEqual(times); // soonest first
    expect((await getEndingSoonSummary(NOW, 2)).rows).toHaveLength(Math.min(2, summary.total));
  });
});

describe("follow-ups reach other screens and stay honest", () => {
  it("Requests/Customers reviews carry the shop's last contact", async () => {
    const { getAccessReviews } = await import("./access-review");
    const id = await shop("ReviewContact", { grants: [{ endsInDays: 5 }] });
    await logFollowUp(ADMIN, { customerId: id, channel: "CALL", outcome: "WILL_ORDER", note: "Monday" }, NOW);
    const reviews = await getAccessReviews([id], NOW);
    expect(reviews.get(id)?.history.lastFollowUp).toMatchObject({ outcome: "WILL_ORDER", note: "Monday", adminName: "Raj" });
  });

  it("a shop that ordered after the last contact leaves Follow-ups due", async () => {
    const id = await shop("OrderedAfterCall", { grants: [{ endsInDays: 6 }] });
    await logFollowUp(ADMIN, { customerId: id, channel: "CALL", outcome: "CALL_BACK", nextAt: new Date(NOW.getTime() - DAY) }, new Date(NOW.getTime() - 2 * DAY));
    expect(ids((await page("due")).rows)).toContain(id);
    await order(id, 50_000, "PLACED", 1); // placed yesterday, after the call
    await refreshShopSummaries([id]); // what placing an order does
    expect(ids((await page("due")).rows)).not.toContain(id);
  });
});
