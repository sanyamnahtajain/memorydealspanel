import { describe, expect, it } from "vitest";

import { cachesToClear, isNewVersion, serviceWorkerUrl, shouldPrompt } from "./app-version";

describe("isNewVersion", () => {
  it("is true only for a real, different deploy", () => {
    expect(isNewVersion("dpl_a", "dpl_b")).toBe(true);
    expect(isNewVersion("dpl_a", "dpl_a")).toBe(false);
    expect(isNewVersion("dpl_a", " dpl_a ")).toBe(false);
  });
  it("never fires on unknown, blank or dev values", () => {
    expect(isNewVersion("dpl_a", undefined)).toBe(false);
    expect(isNewVersion("dpl_a", 42)).toBe(false);
    expect(isNewVersion("dpl_a", "")).toBe(false);
    expect(isNewVersion("dpl_a", "dev")).toBe(false);
    expect(isNewVersion("dev", "dpl_b")).toBe(false);
    expect(isNewVersion("", "dpl_b")).toBe(false);
  });
});

describe("shouldPrompt", () => {
  it("stays hidden for the version the user dismissed, and shows for the next one", () => {
    expect(shouldPrompt("dpl_a", "dpl_b", null)).toBe(true);
    expect(shouldPrompt("dpl_a", "dpl_b", "dpl_b")).toBe(false);
    expect(shouldPrompt("dpl_a", "dpl_c", "dpl_b")).toBe(true);
  });
});

describe("cachesToClear", () => {
  it("drops our versioned caches but keeps artwork and foreign caches", () => {
    expect(cachesToClear(["memorydeals-v9", "memorydeals-v9-dpl_x", "memorydeals-img", "other"])).toEqual([
      "memorydeals-v9",
      "memorydeals-v9-dpl_x",
    ]);
  });
});

describe("serviceWorkerUrl", () => {
  it("carries the build id so each deploy is a new worker script", () => {
    expect(serviceWorkerUrl("dpl_abc")).toBe("/sw.js?v=dpl_abc");
    expect(serviceWorkerUrl("dev")).toBe("/sw.js");
    expect(serviceWorkerUrl("")).toBe("/sw.js");
  });
});
