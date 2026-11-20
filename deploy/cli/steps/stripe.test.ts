import { expect, test } from "vite-plus/test";
import { canKeepWebhook, supersededWebhooks } from "./stripe.ts";

const live = { id: "we_live", status: "enabled" };

test("a new key for the same account keeps the webhook whose secret Convex holds", () => {
  expect(canKeepWebhook([live], "we_live", "whsec_live")).toBe(true);
});

test("switching back to live after test mode does not keep the live webhook with the test secret", () => {
  expect(canKeepWebhook([live], "we_test", "whsec_test")).toBe(false);
});

test("a disabled webhook, or one with no saved secret, is replaced", () => {
  expect(canKeepWebhook([{ id: "we_live", status: "disabled" }], "we_live", "whsec_live")).toBe(
    false,
  );
  expect(canKeepWebhook([live], "we_live", "")).toBe(false);
});

test("a rerun after a failed cleanup removes the old webhook and keeps the active one", () => {
  const old = { id: "we_old", status: "enabled" };

  expect(canKeepWebhook([old, live], "we_live", "whsec_live")).toBe(true);
  expect(supersededWebhooks([old, live], "we_live")).toEqual([old]);
});
