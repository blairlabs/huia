import { mutationGeneric } from "convex/server";
import { v } from "convex/values";
import { Schema } from "effect";
import { z } from "zod";
import { expect, test } from "vite-plus/test";
import { memberSchemaMutation, userSchemaMutation } from "@/convex/lib/schemaMutations";
import { convexIdSchema } from "@/shared/convex-id";

const handler = () => null;

const registeredFunctionSchema = z.object({ exportArgs: z.function({ output: z.string() }) });

test("derives the Convex validator from each argument's encoded type", () => {
  const registered = memberSchemaMutation({
    permission: "discounts:manage",
    audit: false,
    args: Schema.Struct({
      eventId: convexIdSchema("events"),
      code: Schema.Trim,
      count: Schema.FiniteFromString,
      type: Schema.Literals(["percent", "free"]),
      limit: Schema.optionalKey(Schema.NullOr(Schema.Int)),
      active: Schema.Boolean,
    }),
    handler,
  });

  const written = mutationGeneric({
    args: {
      eventId: v.id("events"),
      code: v.string(),
      count: v.string(),
      type: v.union(v.literal("percent"), v.literal("free")),
      limit: v.optional(v.union(v.number(), v.null())),
      active: v.boolean(),
    },
    handler,
  });

  expect(registeredFunctionSchema.parse({ ...registered }).exportArgs()).toBe(
    registeredFunctionSchema.parse({ ...written }).exportArgs(),
  );
});

test("refuses to register arguments that have no Convex validator", () => {
  expect(() =>
    userSchemaMutation({
      audit: false,
      // @ts-expect-error -- arrays have no Convex validator yet.
      args: Schema.Struct({ names: Schema.Array(Schema.String) }),
      handler,
    }),
  ).toThrow('No Convex validator for the Arrays mutation argument "names"');

  expect(() =>
    userSchemaMutation({
      audit: false,
      // @ts-expect-error -- Convex can't store undefined; use Schema.optionalKey.
      args: Schema.Struct({ nickname: Schema.optional(Schema.String) }),
      handler,
    }),
  ).toThrow('No Convex validator for the Undefined mutation argument "nickname"');
});
