/**
 * Copy text to the clipboard — including text that is still being fetched.
 *
 * Safari (iPhone/iPad, macOS) only lets a page write to the clipboard during
 * the tap that asked for it. `await serverAction(); writeText(text)` runs AFTER
 * that moment and is refused, so "Copy list" silently failed on iPhones. The
 * fix is to call `clipboard.write()` synchronously inside the tap with a
 * ClipboardItem whose content is a promise; the browser waits for it.
 *
 * Order of attempts:
 *  1. ClipboardItem with a promise (Safari, Chrome, Edge, Firefox ≥ 127),
 *  2. writeText once the text is ready (older Chromium / Firefox),
 *  3. a hidden textarea + execCommand("copy") (old WebViews).
 *
 * Call it directly from the click handler, BEFORE any `await`.
 */
export async function copyText(source: string | Promise<string>): Promise<void> {
  const text = Promise.resolve(source);
  const clip = typeof navigator !== "undefined" ? navigator.clipboard : undefined;

  if (clip?.write && typeof ClipboardItem !== "undefined") {
    try {
      const blob = text.then((t) => new Blob([t], { type: "text/plain" }));
      await clip.write([new ClipboardItem({ "text/plain": blob })]);
      return;
    } catch (error) {
      // The text itself failed (e.g. the server said no): don't retry.
      await text;
      void error;
    }
  }

  const value = await text;
  if (clip?.writeText) {
    try {
      await clip.writeText(value);
      return;
    } catch {
      // fall through to the legacy path
    }
  }
  if (!legacyCopy(value)) throw new Error("Copy is not available in this browser.");
}

function legacyCopy(value: string): boolean {
  if (typeof document === "undefined") return false;
  const area = document.createElement("textarea");
  area.value = value;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  area.style.pointerEvents = "none";
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
  }
}
