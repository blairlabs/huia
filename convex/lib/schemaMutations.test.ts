import { Schema } from "effect";
import { expect, test } from "vite-plus/test";
import { userSchemaMutation } from "@/convex/lib/schemaMutations";

const handler = () => null;

test("refuses to register arguments that have no Convex validator", () => {
  expect(() =>
    userSchemaMutation({
      audit: false,
      // @ts-expect-error -- numbers have no Convex validator yet.
      args: Schema.Struct({ count: Schema.Number }),
      handler,
    }),
  ).toThrow('No Convex validator for the Number mutation argument "count"');

  expect(() =>
    userSchemaMutation({
      audit: false,
      // @ts-expect-error -- optional fields have no Convex validator yet.
      args: Schema.Struct({ nickname: Schema.optionalKey(Schema.String) }),
      handler,
    }),
  ).toThrow('No Convex validator for the String mutation argument "nickname"');

  expect(() =>
    userSchemaMutation({
      audit: false,
      args: Schema.Struct({ type: Schema.Literal("percentage") }),
      handler,
    }),
  ).toThrow('No Convex validator for the Literal mutation argument "type"');
});
