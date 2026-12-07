/**
 * ModelAllocationBuilder — the bulk-order builder.
 *
 * Covered here: pack-sized stepping, the "+pack" quick add, inline per-row
 * pack errors (red text under the row, mirroring the server rule), the
 * search box filtering the chosen rows, the pinned "N models · M pcs" bar,
 * and the paste mode filling rows + reporting unmatched lines plainly.
 * the model picker (brands, fallthrough search, usual models, typed lines).
 * Both server actions are mocked — this is a pure client-behaviour test.
 */
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

type Catalog = {
  models: { id: string; name: string; brand: string }[];
  preferred: string | null;
  usual: string[];
};
const CATALOG: Catalog = {
  models: [
    { id: "a", name: "S23 Ultra", brand: "Samsung" },
    { id: "s", name: "Galaxy S23", brand: "Samsung" },
    { id: "b", name: "iPhone 15", brand: "Apple" },
    { id: "v", name: "Vivo Y28", brand: "Vivo" },
    { id: "c", name: "Pixel 8", brand: "Google" },
  ],
  preferred: null,
  usual: [],
};
const deviceModelCatalogAction = vi.fn<(input: unknown) => Promise<{ ok: true; data: Catalog }>>(
  async () => ({ ok: true, data: CATALOG }),
);
vi.mock("@/server/actions/device-models", () => ({
  deviceModelCatalogAction: (input: unknown) => deviceModelCatalogAction(input),
}));

const matchBreakdownPasteAction = vi.fn();
vi.mock("@/server/actions/allocation-paste", () => ({
  matchBreakdownPasteAction: (input: unknown) => matchBreakdownPasteAction(input),
}));

import {
  ModelAllocationBuilder,
  type AllocationRow,
} from "./ModelAllocationBuilder";
import { __resetModelCatalogCache } from "./use-model-catalog";

afterEach(() => {
  cleanup();
  matchBreakdownPasteAction.mockReset();
  deviceModelCatalogAction.mockClear();
  deviceModelCatalogAction.mockResolvedValue({ ok: true, data: CATALOG });
  __resetModelCatalogCache();
});

/** Open the picker and wait for the list. */
async function openPicker() {
  fireEvent.click(screen.getByRole("button", { name: /Add (more )?models/ }));
  return screen.findByRole("dialog");
}

const S23: AllocationRow = { modelId: "a", name: "S23 Ultra", qty: 20 };
const IPHONE: AllocationRow = { modelId: "b", name: "iPhone 15", qty: 15 };

function renderBuilder(
  rows: AllocationRow[],
  onChange = vi.fn(),
  props: Partial<React.ComponentProps<typeof ModelAllocationBuilder>> = {},
) {
  render(
    <ModelAllocationBuilder
      value={rows}
      onChange={onChange}
      productId="64b0000000000000000000aa"
      moq={10}
      packMultiple={10}
      {...props}
    />,
  );
  return onChange;
}

describe("inline per-row pack errors", () => {
  it("flags an off-pack quantity under its own row, in red words", () => {
    renderBuilder([S23, IPHONE]);
    // iPhone 15 is at 15 — off the pack of 10.
    expect(screen.getByText("Order in packs of 10")).toBeInTheDocument();
    const qty = screen.getByLabelText("Quantity for iPhone 15");
    expect(qty).toHaveAttribute("aria-invalid", "true");
    // The valid row carries no error.
    expect(
      screen.getByLabelText("Quantity for S23 Ultra"),
    ).not.toHaveAttribute("aria-invalid");
  });

  it("summarises the damage in the pinned bar", () => {
    renderBuilder([S23, IPHONE]);
    expect(screen.getByText("2 models · 35 pcs")).toBeInTheDocument();
    expect(screen.getByText(/Fix 1 model marked in red/)).toBeInTheDocument();
  });

  it("a fully aligned split reads ready", () => {
    renderBuilder([S23, { ...IPHONE, qty: 30 }]);
    expect(screen.getByText("2 models · 50 pcs")).toBeInTheDocument();
    expect(screen.getByText("Ready to add")).toBeInTheDocument();
  });
});

describe("pack-sized stepping", () => {
  it("the + stepper moves to the NEXT multiple of the pack", () => {
    const onChange = renderBuilder([S23]);
    fireEvent.click(screen.getByLabelText("More S23 Ultra"));
    expect(onChange).toHaveBeenCalledWith([{ ...S23, qty: 30 }]);
  });

  it("the − stepper repairs an off-pack value down onto the pack", () => {
    const onChange = renderBuilder([IPHONE]);
    fireEvent.click(screen.getByLabelText("Fewer iPhone 15"));
    expect(onChange).toHaveBeenCalledWith([{ ...IPHONE, qty: 10 }]);
  });

  it("stepping below one pack removes the row", () => {
    const onChange = renderBuilder([{ ...S23, qty: 10 }]);
    fireEvent.click(screen.getByLabelText("Fewer S23 Ultra"));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it("has no +pack quick-add button (owner cut it — the steppers move by pack)", () => {
    renderBuilder([S23]);
    expect(
      screen.queryByLabelText("Add one pack of 10 S23 Ultra"),
    ).not.toBeInTheDocument();
  });
});

describe("per-model minimum (allocation minPerModel)", () => {
  it("flags a row below the aligned minimum, in the server's own words", () => {
    // minPerModel 25 at packs of 10 aligns UP to 30 — 20 pcs is short.
    renderBuilder([S23], vi.fn(), { minPerModel: 25 });
    expect(screen.getByText("Order at least 30 pcs")).toBeInTheDocument();
    expect(screen.getByLabelText("Quantity for S23 Ultra")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByText(/Fix 1 model marked in red/)).toBeInTheDocument();
  });

  it("a row at the aligned minimum carries no error", () => {
    renderBuilder([{ ...S23, qty: 30 }], vi.fn(), { minPerModel: 25 });
    expect(screen.queryByText(/Order at least/)).not.toBeInTheDocument();
    expect(
      screen.getByLabelText("Quantity for S23 Ultra"),
    ).not.toHaveAttribute("aria-invalid");
  });

  it("a newly picked model starts AT the aligned minimum, not at one pack", async () => {
    const onChange = renderBuilder([], vi.fn(), { minPerModel: 25 });
    await openPicker();
    fireEvent.click(await screen.findByRole("tab", { name: /Google/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add Pixel 8" }));
    expect(onChange).toHaveBeenCalledWith([{ modelId: "c", name: "Pixel 8", qty: 30 }]);
  });

  it("without the knob a new model still starts at one pack", async () => {
    const onChange = renderBuilder([]);
    await openPicker();
    fireEvent.click(await screen.findByRole("tab", { name: /Google/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add Pixel 8" }));
    expect(onChange).toHaveBeenCalledWith([{ modelId: "c", name: "Pixel 8", qty: 10 }]);
  });
});

describe("finding in a long chosen list", () => {
  const many: AllocationRow[] = Array.from({ length: 7 }, (_, i) => ({ modelId: `m${i}`, name: `Model ${i}`, qty: 10 }));

  it("a long list gets a find box that narrows the rows", () => {
    renderBuilder([S23, ...many]);
    fireEvent.change(screen.getByLabelText("Find in your list"), { target: { value: "s23" } });
    expect(screen.getByText("S23 Ultra")).toBeInTheDocument();
    expect(screen.queryByText("Model 1")).not.toBeInTheDocument();
    expect(screen.getByText(/Showing 1 of 8 models/)).toBeInTheDocument();
  });

  it("a short list has no find box", () => {
    renderBuilder([S23, IPHONE]);
    expect(screen.queryByLabelText("Find in your list")).not.toBeInTheDocument();
  });
});

describe("adding a custom (typed) model", () => {
  it("offers 'Add as typed' when the search matches nothing", async () => {
    const onChange = renderBuilder([]);
    await openPicker();
    // No product brand, no history → opens on the first brand (Samsung).
    await screen.findByRole("button", { name: "Add Galaxy S23" });
    fireEvent.change(screen.getByLabelText("Search models"), { target: { value: "  Nokia   3310 " } });
    fireEvent.click(await screen.findByRole("button", { name: "Add Nokia 3310" }));
    // Starts at one pack (rules.min), exactly like a master model.
    expect(onChange).toHaveBeenCalledWith([{ modelId: null, custom: true, name: "Nokia 3310", qty: 10 }]);
  });

  it("renders a custom row untagged and unabridged, editable like any row", () => {
    const custom: AllocationRow = {
      modelId: null,
      custom: true,
      name: "Nokia 3310",
      qty: 20,
    };
    const onChange = renderBuilder([custom]);
    // Owner rules: the full typed name shows (never truncated) and typed
    // rows carry NO "custom" badge — to the buyer their model is just a model.
    expect(screen.getByText("Nokia 3310")).toBeInTheDocument();
    expect(screen.queryByText("custom")).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("More Nokia 3310"));
    expect(onChange).toHaveBeenCalledWith([{ ...custom, qty: 30 }]);
    fireEvent.click(screen.getByLabelText("Remove Nokia 3310"));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it("never offers a typed duplicate of an already-chosen row (case-insensitive)", async () => {
    renderBuilder([S23]);
    await openPicker();
    // No product brand, no history → opens on the first brand (Samsung).
    await screen.findByRole("button", { name: "Add Galaxy S23" });
    fireEvent.change(screen.getByLabelText("Search models"), { target: { value: "s23-ULTRA" } });
    expect(screen.queryByRole("button", { name: /Add “?s23-ULTRA/ })).not.toBeInTheDocument();
  });

  it("no typed option when the typed name IS a master model — pick that row", async () => {
    renderBuilder([]);
    await openPicker();
    // No product brand, no history → opens on the first brand (Samsung).
    await screen.findByRole("button", { name: "Add Galaxy S23" });
    fireEvent.change(screen.getByLabelText("Search models"), { target: { value: "pixel-8" } });
    expect(screen.queryByRole("button", { name: /pixel-8/i })).not.toBeInTheDocument();
  });
});

describe("paste mode", () => {
  it("fills the rows from a pasted list; a no-match line is kept as typed", async () => {
    matchBreakdownPasteAction.mockResolvedValue({
      ok: true,
      rows: [
        { modelId: "a", name: "S23 Ultra", qty: 50 },
        { modelId: "c", name: "Redmi Note 13", qty: 30 },
        { modelId: null, custom: true, name: "Nokia 3310", qty: 20 },
      ],
      addedAsTyped: ["Nokia 3310"],
      unreadable: [],
      overflow: 0,
    });

    const onChange = renderBuilder([S23]);
    fireEvent.click(screen.getByRole("button", { name: /Paste list/ }));
    fireEvent.change(screen.getByLabelText("Paste your model list"), {
      target: { value: "S23 Ultra 50\nRedmi Note 13 30\nNokia 3310 20" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Fill models" }));

    expect(
      await screen.findByText("Not in our list — added as typed: Nokia 3310"),
    ).toBeInTheDocument();
    expect(screen.getByText("Filled 3 models.")).toBeInTheDocument();
    // Existing row's qty replaced; new models appended — custom included.
    expect(onChange).toHaveBeenCalledWith([
      { ...S23, qty: 50 },
      { modelId: "c", name: "Redmi Note 13", qty: 30 },
      { modelId: null, custom: true, name: "Nokia 3310", qty: 20 },
    ]);
  });

  it("shows a retryable inline error when the match fails", async () => {
    matchBreakdownPasteAction.mockResolvedValue({
      ok: false,
      message: "Too many tries — wait a moment.",
    });
    renderBuilder([]);
    fireEvent.click(screen.getByRole("button", { name: /Paste list/ }));
    fireEvent.change(screen.getByLabelText("Paste your model list"), {
      target: { value: "S23 Ultra 50" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Fill models" }));

    expect(
      await screen.findByText("Too many tries — wait a moment."),
    ).toBeInTheDocument();
    // The button is enabled again — the buyer can retry.
    expect(screen.getByRole("button", { name: "Fill models" })).toBeEnabled();
  });
});

describe("model picker (customer report: a Samsung glass listed only iPhones)", () => {
  it("opens on the brand the product is for, and a brand tap lists that brand", async () => {
    deviceModelCatalogAction.mockResolvedValue({ ok: true, data: { ...CATALOG, preferred: "Samsung" } });
    renderBuilder([]);
    await openPicker();
    expect(await screen.findByRole("tab", { name: /Samsung/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Add Galaxy S23" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add iPhone 15" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Vivo/ }));
    expect(screen.getByRole("button", { name: "Add Vivo Y28" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add Galaxy S23" })).not.toBeInTheDocument();
  });

  it("search with no match in this brand shows other brands' matches right below", async () => {
    deviceModelCatalogAction.mockResolvedValue({ ok: true, data: { ...CATALOG, preferred: "Samsung" } });
    renderBuilder([]);
    await openPicker();
    await screen.findByRole("button", { name: "Add Galaxy S23" });
    fireEvent.change(screen.getByLabelText("Search models"), { target: { value: "iphone" } });
    expect(screen.getByText(/No Samsung model matches/)).toBeInTheDocument();
    expect(screen.getByText("In other brands")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add iPhone 15" })).toBeInTheDocument();
  });

  it("a repeat buyer lands on the models they ordered before", async () => {
    deviceModelCatalogAction.mockResolvedValue({ ok: true, data: { ...CATALOG, usual: ["v", "b"] } });
    renderBuilder([]);
    await openPicker();
    expect(await screen.findByRole("tab", { name: /Ordered before/ })).toHaveAttribute("aria-selected", "true");
    const adds = screen.getAllByRole("button", { name: /^Add / }).map((b) => b.getAttribute("aria-label"));
    expect(adds).toEqual(["Add Vivo Y28", "Add iPhone 15"]);
  });

  it("a chosen model shows its stepper in the list; Done closes the picker", async () => {
    const onChange = renderBuilder([{ modelId: "c", name: "Pixel 8", qty: 10 }]);
    await openPicker();
    fireEvent.click(await screen.findByRole("tab", { name: /Google/ }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByLabelText("More Pixel 8"));
    expect(onChange).toHaveBeenCalledWith([{ modelId: "c", name: "Pixel 8", qty: 20 }]);
    fireEvent.click(within(dialog).getByRole("button", { name: /Done/ }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("a failed load says so and retries", async () => {
    deviceModelCatalogAction.mockResolvedValueOnce({ ok: false, error: "Network down" } as never);
    renderBuilder([]);
    await openPicker();
    expect(await screen.findByText("Couldn't load the models")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByRole("button", { name: "Add Galaxy S23" })).toBeInTheDocument();
  });
});
