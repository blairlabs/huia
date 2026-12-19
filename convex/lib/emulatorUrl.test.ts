import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { EmulatorUrlError, parseEmulatorUrl } from "@/convex/lib/emulatorUrl";

test("an emulator URL becomes its host, port and scheme", () => {
  expect(parseEmulatorUrl("STRIPE_API_BASE_URL", "https://127.0.0.1:12111")).toEqual(
    Result.succeed({ host: "127.0.0.1", port: 12_111, secure: true }),
  );
  expect(parseEmulatorUrl("STRIPE_API_BASE_URL", "http://localhost")).toEqual(
    Result.succeed({ host: "localhost", port: undefined, secure: false }),
  );
});

test("an emulator URL that is not absolute is a typed error naming its environment variable", () => {
  const parsed = parseEmulatorUrl("STRIPE_API_BASE_URL", "127.0.0.1:12111");
  const failure = Result.isFailure(parsed) ? parsed.failure : null;

  expect(failure).toBeInstanceOf(EmulatorUrlError);
  expect(failure).toMatchObject({
    operation: "parseEmulatorUrl",
    reason: "InvalidUrl",
    envName: "STRIPE_API_BASE_URL",
    message: expect.stringContaining("STRIPE_API_BASE_URL is not a valid URL"),
  });
  expect(failure?.cause).toBeInstanceOf(TypeError);
});
