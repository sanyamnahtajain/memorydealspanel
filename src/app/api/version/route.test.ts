import { describe, expect, it } from "vitest";

import { GET } from "./route";

describe("GET /api/version", () => {
  it("answers the build version and is never cached", async () => {
    const res = GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { version: string };
    expect(typeof body.version).toBe("string");
    expect(body.version.length).toBeGreaterThan(0);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("cdn-cache-control")).toBe("no-store");
  });
});
