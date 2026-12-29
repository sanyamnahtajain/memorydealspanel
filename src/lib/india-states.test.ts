import { describe, expect, it } from "vitest";

import { INDIAN_STATES } from "@/lib/shipping";
import { STATE_CODE, STATE_TILE, TILE_COLS, TILE_ROWS, normalizeState, stateFromGstCode, tidyCity } from "./india-states";

describe("normalizeState", () => {
  it.each([
    ["Haryana", "Haryana"],
    [" haryana ", "Haryana"],
    ["New Delhi", "Delhi"],
    ["NCT of Delhi", "Delhi"],
    ["UP", "Uttar Pradesh"],
    ["uttar pradesh", "Uttar Pradesh"],
    ["Orissa", "Odisha"],
    ["J&K", "Jammu and Kashmir"],
    ["Jammu & Kashmir", "Jammu and Kashmir"],
    ["Pondicherry", "Puducherry"],
    ["Tamil Nadu State", "Tamil Nadu"],
  ])("%s → %s", (raw, want) => {
    expect(normalizeState(raw)).toBe(want);
  });

  it("rejects what is not a state", () => {
    for (const raw of ["", "  ", "Faridabad", "India", 42, null, undefined]) {
      expect(normalizeState(raw)).toBeNull();
    }
  });

  it("knows every state in the checkout list", () => {
    for (const s of INDIAN_STATES) expect(normalizeState(s)).toBe(s);
  });
});

describe("stateFromGstCode", () => {
  it("maps GST codes, including the old Andhra and Daman codes", () => {
    expect(stateFromGstCode("06")).toBe("Haryana");
    expect(stateFromGstCode("07")).toBe("Delhi");
    expect(stateFromGstCode("28")).toBe("Andhra Pradesh");
    expect(stateFromGstCode("25")).toBe("Dadra and Nagar Haveli and Daman and Diu");
    expect(stateFromGstCode("97")).toBeNull();
    expect(stateFromGstCode("6")).toBeNull();
    expect(stateFromGstCode(null)).toBeNull();
  });
});

describe("tile grid", () => {
  it("gives every state a code and a unique tile inside the grid", () => {
    const seen = new Set<string>();
    for (const s of INDIAN_STATES) {
      expect(STATE_CODE[s]).toMatch(/^[A-Z]{2}$/);
      const [c, r] = STATE_TILE[s];
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThan(TILE_COLS);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(TILE_ROWS);
      const k = `${c},${r}`;
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
    expect(new Set(Object.values(STATE_CODE)).size).toBe(INDIAN_STATES.length);
  });
});

describe("tidyCity", () => {
  it("title-cases and trims, and drops junk", () => {
    expect(tidyCity("  faridabad ")).toBe("Faridabad");
    expect(tidyCity("NEW  DELHI")).toBe("New Delhi");
    expect(tidyCity("1")).toBeNull();
    expect(tidyCity("123456")).toBeNull();
    expect(tidyCity(undefined)).toBeNull();
  });
});
