import { describe, expect, it } from "vitest";

import { myHistoryNote, type MyHistory } from "./my-history";

const NOW = new Date("2026-12-02T12:00:00Z");
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const h = (over: Partial<MyHistory>): MyHistory => ({
  ordersTotal: 0,
  lastOrderAt: null,
  requestsTotal: 1,
  approvalsTotal: 0,
  approvalsSinceLastOrder: 0,
  spentLabel: null,
  priceAccess: false,
  ...over,
});

describe("myHistoryNote — what the customer is told", () => {
  it("warns plainly after repeated approvals with no order", () => {
    const n = myHistoryNote(h({ approvalsTotal: 3, approvalsSinceLastOrder: 3, requestsTotal: 3 }), NOW)!;
    expect(n.tone).toBe("danger");
    expect(n.title).toBe("You got prices 3 times, but did not order.");
    expect(n.body).toMatch(/call or WhatsApp the shop/);
  });

  it("says 'not ordered in the last 60 days' (owner's wording)", () => {
    const n = myHistoryNote(h({ ordersTotal: 4, lastOrderAt: ago(75), approvalsTotal: 2, approvalsSinceLastOrder: 1 }), NOW)!;
    expect(n.tone).toBe("warning");
    expect(n.title).toBe("You have not ordered in the last 60 days.");
  });

  it("approved before and never ordered counts as quiet too", () => {
    expect(myHistoryNote(h({ approvalsTotal: 1, approvalsSinceLastOrder: 1 }), NOW)!.title).toMatch(/60 days/);
  });

  it("thanks a shop that ordered recently", () => {
    const n = myHistoryNote(h({ ordersTotal: 9, lastOrderAt: ago(12), approvalsTotal: 1, priceAccess: true }), NOW)!;
    expect(n.tone).toBe("success");
    expect(n.body).toMatch(/12 days ago/);
  });

  it("welcomes a brand-new shop", () => {
    expect(myHistoryNote(h({}), NOW)!.tone).toBe("info");
  });
});
