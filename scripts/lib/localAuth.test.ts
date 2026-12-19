import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { LocalAuthSeedError, parseLocalAuthState } from "./localAuth.ts";

test("seeded users are read from the convex output", () => {
  const output = JSON.stringify({
    seeded: true,
    users: [{ subject: "s1", email: "a@example.com", name: "Ada Lovelace" }],
  });

  expect(parseLocalAuthState(output)).toEqual(
    Result.succeed({
      seeded: true,
      users: [{ subject: "s1", email: "a@example.com", name: "Ada Lovelace" }],
    }),
  );
});

test("output that is not JSON is reported as invalid", () => {
  const failure = Result.getOrThrow(Result.flip(parseLocalAuthState("Bundling...")));

  expect(failure).toBeInstanceOf(LocalAuthSeedError);
  expect(failure).toMatchObject({ operation: "readLocalUsers", reason: "InvalidOutput" });
});

test.each([
  ["a missing users list", { seeded: true }],
  ["a user without an email", { users: [{ subject: "s1" }] }],
])("output with %s is reported as invalid", (_name, output) => {
  const failure = Result.getOrThrow(Result.flip(parseLocalAuthState(JSON.stringify(output))));

  expect(failure).toBeInstanceOf(LocalAuthSeedError);
  expect(failure).toMatchObject({ reason: "InvalidOutput" });
  expect(failure.message).toContain("users list");
});
