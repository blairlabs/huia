import { expect, test } from "vite-plus/test";
import { z } from "zod";
import { parseValidated } from "@/lib/schema-validator";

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
