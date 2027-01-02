import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { ROOT } from "../../lib/convex.ts";
import { STRIPE_EMULATOR_STATE_FILE } from "./config.ts";
import { StripeEmulatorStateError, loadStoredState } from "./store.ts";

function stateFile(content?: string): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "stripe-state-")), "state.json");

  if (content !== undefined) writeFileSync(file, content);

  return file;
}

const dispute = {
  id: "dp_pi_1",
  object: "dispute",
  payment_intent: "pi_1",
  charge: "ch_pi_1",
  amount: 1200,
  status: "won",
};

test("loadStoredState returns an empty state when the file is missing", () => {
  const loaded = loadStoredState(stateFile());

  expect(Result.isSuccess(loaded) ? loaded.success.disputes : undefined).toEqual({});
});

test("loadStoredState keeps valid entries and drops malformed ones", () => {
  const loaded = loadStoredState(
    stateFile(
      JSON.stringify({
        disputes: { dp_pi_1: dispute, dp_pi_2: { ...dispute, status: "nope" } },
        checkoutSessions: { cs_bad: { lineItems: "nope" } },
      }),
    ),
  );

  expect(Result.isSuccess(loaded) ? loaded.success.disputes : undefined).toEqual({
    dp_pi_1: dispute,
  });
  expect(Result.isSuccess(loaded) ? loaded.success.checkoutSessions : undefined).toEqual({});
});

test("loadStoredState fails with InvalidJson for corrupt content", () => {
  const failure = Result.getOrThrow(Result.flip(loadStoredState(stateFile("{nope"))));

  expect(failure).toBeInstanceOf(StripeEmulatorStateError);
  expect(failure).toMatchObject({ operation: "loadStoredState", reason: "InvalidJson" });
  expect(failure.cause).toBeDefined();
});

test("loadStoredState fails with InvalidShape when the content is not an object", () => {
  const failure = Result.getOrThrow(Result.flip(loadStoredState(stateFile("[]"))));

  expect(failure).toMatchObject({ reason: "InvalidShape" });
});

test("loadStoredState fails with ReadFailed when the state file cannot be read", () => {
  const file = stateFile();
  mkdirSync(file);

  const failure = Result.getOrThrow(Result.flip(loadStoredState(file)));

  expect(failure).toMatchObject({ reason: "ReadFailed", path: file });
  expect(failure.cause).toBeDefined();
});

test("emulator tests keep their state away from the developer's state file", () => {
  expect(STRIPE_EMULATOR_STATE_FILE).not.toBe(path.join(ROOT, ".convex/stripe-emulator.json"));
});
