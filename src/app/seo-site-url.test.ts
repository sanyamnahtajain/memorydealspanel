import { afterEach, describe, expect, it, vi } from "vitest";

import { PRIMARY_SITE_URL, siteBaseUrl } from "@/app/seo-site-url";

describe("siteBaseUrl", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("uses the explicit site URL when set", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://example.test/");
    expect(siteBaseUrl()).toBe("https://example.test");
  });

  it("is always the main shop on a production deploy, whatever domain Vercel picks", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "fbd.thememorydeals.com");
    expect(siteBaseUrl()).toBe(PRIMARY_SITE_URL);
  });

  it("uses the deploy URL on previews", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_URL", "memorydeals-abc.vercel.app");
    expect(siteBaseUrl()).toBe("https://memorydeals-abc.vercel.app");
  });
});
