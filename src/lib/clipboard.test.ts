import { afterEach, describe, expect, it, vi } from "vitest";

import { copyText } from "./clipboard";

class FakeItem {
  constructor(public readonly items: Record<string, Promise<Blob>>) {}
}

afterEach(() => vi.unstubAllGlobals());

describe("copyText", () => {
  it("starts the write at once with a pending promise (Safari keeps the tap)", async () => {
    const write = vi.fn(async (items: FakeItem[]) => {
      expect(await (await items[0].items["text/plain"]).text()).toBe("list");
    });
    vi.stubGlobal("ClipboardItem", FakeItem);
    vi.stubGlobal("navigator", { clipboard: { write, writeText: vi.fn() } });

    let resolve!: (t: string) => void;
    const done = copyText(new Promise<string>((r) => (resolve = r)));
    expect(write).toHaveBeenCalledTimes(1); // called before the text exists
    resolve("list");
    await done;
  });

  it("falls back to writeText when ClipboardItem is missing or refuses", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await copyText(Promise.resolve("a"));
    expect(writeText).toHaveBeenCalledWith("a");

    vi.stubGlobal("ClipboardItem", FakeItem);
    vi.stubGlobal("navigator", { clipboard: { write: vi.fn(async () => Promise.reject(new Error("no"))), writeText } });
    await copyText("b");
    expect(writeText).toHaveBeenCalledWith("b");
  });

  it("rejects with the server's error and never copies it", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("ClipboardItem", FakeItem);
    vi.stubGlobal("navigator", { clipboard: { write: vi.fn(async (i: FakeItem[]) => void (await i[0].items["text/plain"])), writeText } });
    await expect(copyText(Promise.reject(new Error("Not allowed")))).rejects.toThrow("Not allowed");
    expect(writeText).not.toHaveBeenCalled();
  });
});
