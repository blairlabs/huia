import { afterEach, expect, test, vi } from "vite-plus/test";
import { copyText } from "@/lib/clipboard";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("copies the exact text when the clipboard is available", async () => {
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });

  await expect(copyText("EARLYBIRD")).resolves.toBe(true);
  expect(writeText).toHaveBeenCalledExactlyOnceWith("EARLYBIRD");
});

test("lets callers offer manual copying when the clipboard is unavailable", async () => {
  vi.stubGlobal("navigator", {});

  await expect(copyText("EARLYBIRD")).resolves.toBe(false);
});

test("does not report success when the browser denies the write", async () => {
  const writeText = vi
    .fn<(text: string) => Promise<void>>()
    .mockRejectedValue(new DOMException("Permission denied", "NotAllowedError"));

  vi.stubGlobal("navigator", { clipboard: { writeText } });

  await expect(copyText("EARLYBIRD")).resolves.toBe(false);
});
