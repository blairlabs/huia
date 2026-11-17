import { describe, expect, it, vi } from "vite-plus/test";
import type * as SentryClient from "@/lib/sentry-client";
import { connectSentry } from "@/lib/error-tracking";

function fakeClient(): typeof SentryClient {
  return {
    initSentry: vi.fn<typeof SentryClient.initSentry>(),
    captureException: vi.fn<typeof SentryClient.captureException>(),
  };
}

describe("connectSentry", () => {
  it("never downloads the Sentry SDK when no DSN is set", async () => {
    const importClient = vi.fn<() => Promise<typeof SentryClient>>(() =>
      Promise.resolve(fakeClient()),
    );

    await expect(connectSentry(undefined, "abc123", importClient)).resolves.toBeNull();
    expect(importClient).not.toHaveBeenCalled();
  });

  it("starts the SDK with the DSN and release", async () => {
    const client = fakeClient();

    await expect(
      connectSentry("https://key@errors.example/1", "abc123", () => Promise.resolve(client)),
    ).resolves.toBe(client);
    expect(client.initSentry).toHaveBeenCalledWith("https://key@errors.example/1", "abc123");
  });
});
