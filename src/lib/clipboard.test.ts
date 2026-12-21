import { Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { copyText } from "@/lib/clipboard";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("copies the exact text when the clipboard is available", async () => {
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });

  expect(Result.isSuccess(await copyText("EARLYBIRD"))).toBe(true);
  expect(writeText).toHaveBeenCalledExactlyOnceWith("EARLYBIRD");
});

test("lets callers offer manual copying when the clipboard is unavailable", async () => {
  vi.stubGlobal("navigator", {});

  const copied = await copyText("EARLYBIRD");

  expect(Result.isFailure(copied) && copied.failure.reason).toBe("Unavailable");
});

test("does not report success when the browser denies the write", async () => {
  const writeText = vi
    .fn<(text: string) => Promise<void>>()
    .mockRejectedValue(new DOMException("Permission denied", "NotAllowedError"));

  vi.stubGlobal("navigator", { clipboard: { writeText } });

  const copied = await copyText("EARLYBIRD");

  expect(Result.isFailure(copied) && copied.failure.reason).toBe("Rejected");
});

test("lets an error other than the browser's refusal reject as a defect", async () => {
  const defect = new TypeError("writeText is not a function");
  const writeText = vi.fn<(text: string) => Promise<void>>().mockRejectedValue(defect);

  vi.stubGlobal("navigator", { clipboard: { writeText } });

  await expect(copyText("EARLYBIRD")).rejects.toBe(defect);
});
