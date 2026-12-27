import { describe, expect, it } from "vitest";
import {
  DEFAULT_FEEDBACK_SETTINGS,
  daysAgoLabel,
  feedbackSettingsSchema,
  isFeedbackDue,
  parseFeedbackSettings,
  parseOrderFeedback,
  wentOutAt,
} from "./feedback";
import { feedbackMessage, MESSAGE_USES, type MessageKit } from "./message-templates";

const DAY = 86_400_000;
const now = new Date("2026-12-27T12:00:00Z");
const ago = (d: number) => new Date(now.getTime() - d * DAY);

describe("wentOutAt", () => {
  it("prefers dispatched, then fulfilled, then placed", () => {
    expect(wentOutAt({ placedAt: ago(9), dispatchedAt: ago(6), fulfilledAt: ago(2) })).toEqual(ago(6));
    expect(wentOutAt({ placedAt: ago(9), dispatchedAt: null, fulfilledAt: ago(2) })).toEqual(ago(2));
    expect(wentOutAt({ placedAt: ago(9), dispatchedAt: null, fulfilledAt: null })).toEqual(ago(9));
  });
});

describe("isFeedbackDue (5 days after, last 14 days)", () => {
  const s = DEFAULT_FEEDBACK_SETTINGS;
  const o = (d: number) => ({ placedAt: ago(d + 1), dispatchedAt: null, fulfilledAt: ago(d) });
  it("is not due before the wait is over", () => expect(isFeedbackDue(o(4), s, now)).toBe(false));
  it("is due from day 5", () => expect(isFeedbackDue(o(5), s, now)).toBe(true));
  it("is due inside the window", () => expect(isFeedbackDue(o(13), s, now)).toBe(true));
  it("drops out after the look-back", () => expect(isFeedbackDue(o(15), s, now)).toBe(false));
});

describe("settings", () => {
  it("defaults when missing or broken", () => {
    expect(parseFeedbackSettings(null)).toEqual(DEFAULT_FEEDBACK_SETTINGS);
    expect(parseFeedbackSettings({ daysAfterDispatch: -3 })).toEqual(DEFAULT_FEEDBACK_SETTINGS);
  });
  it("refuses a look-back shorter than the wait", () => {
    expect(feedbackSettingsSchema.safeParse({ enabled: true, daysAfterDispatch: 10, lookbackDays: 7 }).success).toBe(false);
    expect(feedbackSettingsSchema.safeParse({ enabled: true, daysAfterDispatch: 6, lookbackDays: 20 }).success).toBe(true);
  });
});

describe("helpers", () => {
  it("parses stored feedback defensively", () => {
    expect(parseOrderFeedback(null)).toBeNull();
    expect(parseOrderFeedback({ askedAt: "2026-12-27T00:00:00Z", rating: 9 })).toMatchObject({ rating: null, channel: "WHATSAPP" });
  });
  it("labels days ago", () => {
    expect(daysAgoLabel(ago(0), now)).toBe("today");
    expect(daysAgoLabel(ago(1), now)).toBe("1 day ago");
    expect(daysAgoLabel(ago(6), now)).toBe("6 days ago");
  });
  it("fills the feedback message with orders and the send date", () => {
    const texts = Object.fromEntries(Object.entries(MESSAGE_USES).map(([k, v]) => [k, v.text])) as MessageKit["texts"];
    const kit: MessageKit = { texts, facts: { minOrderPaise: null, shopCode: null } };
    const msg = feedbackMessage(kit, {
      contactName: "Ravi",
      businessName: "Sharma Mobile",
      orderNumbers: ["MD-1", "MD-2"],
      sentAt: new Date("2026-12-22T06:00:00Z"),
    });
    expect(msg).toContain("Namaste Ravi");
    expect(msg).toContain("MD-1, MD-2");
    expect(msg).toContain("22 Dec");
  });
});
