import { prisma } from "@/server/db";
import { swrCached } from "@/server/cache/swr";
import { ejNumber, fromEj } from "@/server/lib/ejson";
import {
  STATE_CODE,
  normalizeState,
  stateFromGstCode,
  tidyCity,
  type IndianState,
} from "@/lib/india-states";

/**
 * Where we deliver — the main site's "We deliver across India" infographic
 * (owner request, 29 Dec 2026). COUNTS ONLY: states and cities with how many
 * shops and orders; never a shop name, phone or address leaves this file.
 *
 *   shops  = customers that are APPROVED or EXPIRED (approved once; their
 *            price window has since closed) — real shops, not sign-ups.
 *   orders = every order except CANCELLED.
 *   state  = the delivery address's state, else the GST state, else the
 *            place-of-supply state. Free text is normalised ("UP", "New
 *            Delhi", "orissa"); anything unrecognised is left out.
 *
 * Grouped inside Mongo (one row per distinct address shape, not per order),
 * so it stays cheap as orders grow, and cached for an hour per instance.
 */

export type ReachState = { state: IndianState; code: string; shops: number; orders: number };
export type ReachCity = { city: string; state: IndianState | null; shops: number };
export type DeliveryReach = {
  states: ReachState[];
  topCities: ReachCity[];
  totals: { states: number; cities: number; shops: number; orders: number };
};

export const EMPTY_REACH: DeliveryReach = {
  states: [],
  topCities: [],
  totals: { states: 0, cities: 0, shops: 0, orders: 0 },
};

export type CustomerGroup = { s?: unknown; g?: unknown; p?: unknown; c?: unknown; n: number };
export type OrderGroup = { s?: unknown; customerId?: string | null; n: number };

/** The state of a shop from its saved details (address first). */
export function shopState(g: { s?: unknown; g?: unknown; p?: unknown }): IndianState | null {
  return normalizeState(g.s) ?? stateFromGstCode(g.g) ?? stateFromGstCode(g.p);
}

/** Pure tally — the DB groups go in, the public counts come out. */
export function tallyReach(
  customers: CustomerGroup[],
  orders: OrderGroup[],
  stateOfCustomer: (id: string) => IndianState | null,
  topCityCount = 8,
): DeliveryReach {
  const byState = new Map<IndianState, ReachState>();
  const row = (s: IndianState) => {
    let r = byState.get(s);
    if (!r) {
      r = { state: s, code: STATE_CODE[s], shops: 0, orders: 0 };
      byState.set(s, r);
    }
    return r;
  };
  const cities = new Map<string, ReachCity>();
  let shops = 0;

  for (const g of customers) {
    const n = Math.max(0, Math.floor(g.n || 0));
    if (!n) continue;
    shops += n;
    const s = shopState(g);
    if (s) row(s).shops += n;
    const city = tidyCity(g.c);
    if (city) {
      const k = city.toLowerCase();
      const c = cities.get(k) ?? { city, state: s, shops: 0 };
      c.shops += n;
      if (!c.state && s) c.state = s;
      cities.set(k, c);
    }
  }

  let orderTotal = 0;
  for (const g of orders) {
    const n = Math.max(0, Math.floor(g.n || 0));
    if (!n) continue;
    orderTotal += n;
    const s = normalizeState(g.s) ?? (g.customerId ? stateOfCustomer(g.customerId) : null);
    if (s) row(s).orders += n;
  }

  const states = [...byState.values()]
    .filter((r) => r.shops > 0 || r.orders > 0)
    .sort((a, b) => b.orders - a.orders || b.shops - a.shops || a.state.localeCompare(b.state));
  const topCities = [...cities.values()]
    .sort((a, b) => b.shops - a.shops || a.city.localeCompare(b.city))
    .slice(0, topCityCount);

  return {
    states,
    topCities,
    totals: { states: states.length, cities: cities.size, shops, orders: orderTotal },
  };
}

const SHOP_STATUSES = ["APPROVED", "EXPIRED"];

async function computeReach(): Promise<DeliveryReach> {
  const [customerRows, orderRows] = await Promise.all([
    prisma.customer.aggregateRaw({
      pipeline: [
        { $match: { status: { $in: SHOP_STATUSES } } },
        {
          $group: {
            _id: {
              s: "$shippingDetails.state",
              g: "$gstStateCode",
              p: "$placeOfSupplyStateCode",
              c: { $ifNull: ["$shippingDetails.city", "$city"] },
            },
            n: { $sum: 1 },
          },
        },
      ],
    }),
    prisma.order.aggregateRaw({
      pipeline: [
        { $match: { status: { $ne: "CANCELLED" } } },
        {
          $group: {
            // Orders that carry a state group by state alone; the rest by
            // customer, whose saved details supply the state.
            _id: {
              s: "$shippingDetails.state",
              customerId: { $cond: [{ $gt: ["$shippingDetails.state", null] }, null, "$customerId"] },
            },
            n: { $sum: 1 },
          },
        },
      ],
    }),
  ]);

  const customers: CustomerGroup[] = (customerRows as unknown as Array<{ _id: Record<string, unknown>; n: unknown }>).map((r) => ({
    s: r._id?.s,
    g: r._id?.g,
    p: r._id?.p,
    c: r._id?.c,
    n: ejNumber(r.n),
  }));
  const orders: OrderGroup[] = (orderRows as unknown as Array<{ _id: Record<string, unknown>; n: unknown }>).map((r) => ({
    s: r._id?.s,
    customerId: (fromEj(r._id?.customerId) as string | null) ?? null,
    n: ejNumber(r.n),
  }));

  const needIds = [...new Set(orders.filter((o) => o.customerId && !normalizeState(o.s)).map((o) => o.customerId as string))];
  const owners = needIds.length
    ? await prisma.customer.findMany({
        where: { id: { in: needIds } },
        select: { id: true, shippingDetails: true, gstStateCode: true, placeOfSupplyStateCode: true },
      })
    : [];
  const stateById = new Map<string, IndianState | null>(
    owners.map((c) => [
      c.id,
      shopState({
        s: (c.shippingDetails as { state?: unknown } | null)?.state,
        g: c.gstStateCode,
        p: c.placeOfSupplyStateCode,
      }),
    ]),
  );

  return tallyReach(customers, orders, (id) => stateById.get(id) ?? null);
}

/** The public delivery counts, cached for an hour (empty on failure). */
export function getDeliveryReach(): Promise<DeliveryReach> {
  return swrCached<DeliveryReach>("delivery-reach", computeReach, {
    ttlMs: 60 * 60 * 1000,
    coldBudgetMs: 6_000,
    fallback: EMPTY_REACH,
    label: "delivery reach",
  });
}
