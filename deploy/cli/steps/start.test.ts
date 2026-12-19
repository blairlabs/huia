import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { DnsLookupError } from "../errors.ts";
import { addressesOf } from "./start.ts";

function failingWith(code: string) {
  return () => Promise.reject(Object.assign(new Error(`queryA ${code} example.org`), { code }));
}

test("a name with addresses returns them", async () => {
  const result = await addressesOf("example.org", () => Promise.resolve(["203.0.113.5"]));

  expect(Result.getOrThrow(result)).toEqual(["203.0.113.5"]);
});

test("a name that does not exist or has no A record is an empty list", async () => {
  expect(Result.getOrThrow(await addressesOf("example.org", failingWith("ENOTFOUND")))).toEqual([]);
  expect(Result.getOrThrow(await addressesOf("example.org", failingWith("ENODATA")))).toEqual([]);
});

test.each(["ETIMEOUT", "ECONNREFUSED", "ESERVFAIL"])(
  "a resolver that fails with %s is reported instead of looking like no address",
  async (code) => {
    const result = await addressesOf("example.org", failingWith(code));

    expect(Result.isFailure(result) && result.failure).toBeInstanceOf(DnsLookupError);
    expect(Result.isFailure(result) && result.failure).toMatchObject({
      reason: "ResolverFailed",
      hostname: "example.org",
      code,
    });
  },
);

test("an error that is not a system error is a defect and still rejects", async () => {
  await expect(
    addressesOf("example.org", () => Promise.reject(new TypeError("bad argument"))),
  ).rejects.toThrow("bad argument");
});
