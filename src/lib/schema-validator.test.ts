import { Effect, Schema, SchemaGetter } from "effect";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import { parseValidated, schemaValidator } from "@/lib/schema-validator";

const schema = z.object({ count: z.string().transform(Number), label: z.string().min(1) });

test("returns the schema output for a value the submit validator accepted", () => {
  expect(parseValidated(schema, { count: "3", label: "Door" })).toEqual({
    count: 3,
    label: "Door",
  });
});

test("throws a defect when a value the submit validator should have rejected reaches the parse", () => {
  expect(() => parseValidated(schema, { count: "3", label: "" })).toThrow(
    "Submitted form value failed its validated schema",
  );
});

const effectSchema = Schema.toStandardSchemaV1(
  Schema.Struct({
    count: Schema.FiniteFromString,
    label: Schema.String.check(Schema.isMinLength(1, { message: "Label is required" })),
  }),
);

test("validates and parses with an Effect Schema", () => {
  const validate = schemaValidator(effectSchema);

  expect(validate({ count: "3", label: "Door" })).toBeUndefined();
  expect(validate({ count: "3", label: "" })).toBe("Label is required");
  expect(parseValidated(effectSchema, { count: "3", label: "Door" })).toEqual({
    count: 3,
    label: "Door",
  });
});

test("throws a defect when a schema validates asynchronously", () => {
  const asynchronous = Schema.toStandardSchemaV1(
    Schema.String.pipe(
      Schema.decode({
        decode: SchemaGetter.transformEffect((value: string) =>
          Effect.promise(async () => await Promise.resolve(value)),
        ),
        encode: SchemaGetter.passthrough(),
      }),
    ),
  );

  expect(() => schemaValidator(asynchronous)("Door")).toThrow(
    "Form schemas must validate synchronously",
  );
  expect(() => parseValidated(asynchronous, "Door")).toThrow(
    "Form schemas must validate synchronously",
  );
});
