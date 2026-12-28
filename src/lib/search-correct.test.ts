import { describe, expect, it } from "vitest";
import { buildVocabulary, correctQuery, editDistance } from "./search-correct";

const v = buildVocabulary(["Ambrane Power Bank 20000mAh", "boAt Airpods 141", "Realme Charger 33W", "Neckband", "Power Banks"]);

describe("correctQuery", () => {
  it("splits a joined word", () => expect(correctQuery("powerbank", v)).toBe("power bank"));
  it("joins split words", () => expect(correctQuery("air pods", v)).toBe("airpods"));
  it("fixes one wrong letter", () => expect(correctQuery("chargar", v)).toBe("charger"));
  it("fixes swapped letters", () => expect(correctQuery("ambrnae", v)).toBe("ambrane"));
  it("keeps known words and numbers", () => expect(correctQuery("realme 33w", v)).toBeNull());
  it("leaves very short words alone", () => expect(correctQuery("pb", v)).toBeNull());
});

describe("editDistance", () => {
  it("counts an adjacent swap as one", () => expect(editDistance("ambrnae", "ambrane")).toBe(1));
  it("stops early past the cap", () => expect(editDistance("abcdefgh", "zzzzzzzz", 2)).toBe(3));
});
