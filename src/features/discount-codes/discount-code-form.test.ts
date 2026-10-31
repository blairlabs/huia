import type { FunctionArgs } from "convex/server";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { z } from "zod";
import type { api } from "@/convex/_generated/api";
import {
  discountCodeFormSchema,
  formStateForCode,
} from "@/features/discount-codes/discount-code-form";

const TICKET_PRICE_CENTS = 2_500;

function issuesFor(values: Partial<ReturnType<typeof formStateForCode>>) {
  const result = discountCodeFormSchema(TICKET_PRICE_CENTS).safeParse({
    ...formStateForCode(),
    code: "save",
    value: "20",
    ...values,
  });

  return result.success ? [] : result.error.issues.map(({ path, message }) => ({ path, message }));
}

describe("discountCodeFormSchema", () => {
  it("shows a field error for a fractional maxUses", () => {
    expect(issuesFor({ maxUses: "1.5" })).toEqual([
      { path: ["maxUses"], message: "Max uses must be a whole number of at least 1" },
    ]);
  });

  it("shows a field error for a maxUses below 1", () => {
    expect(issuesFor({ maxUses: "0" })).toEqual([
      { path: ["maxUses"], message: "Max uses must be a whole number of at least 1" },
    ]);
  });

  it("parses the form into the create mutation's arguments", () => {
    expect(
      discountCodeFormSchema(TICKET_PRICE_CENTS).parse({
        ...formStateForCode(),
        code: " save ",
        type: "amount",
        value: "5.00",
        maxUses: "3",
      }),
    ).toEqual({
      code: "SAVE",
      type: "amount",
      value: 500,
      maxUses: 3,
      validFrom: undefined,
      validUntil: undefined,
      active: true,
    });
  });

  it("rejects an amount above the ticket price on the value field", () => {
    expect(issuesFor({ type: "amount", value: "30" })).toEqual([
      { path: ["value"], message: "Amount must be between $0.01 and the ticket price" },
    ]);
  });

  it("rejects a validity window that ends before it starts on the end field", () => {
    expect(issuesFor({ validFrom: "2026-11-02T10:00", validUntil: "2026-11-01T10:00" })).toEqual([
      { path: ["validUntil"], message: "The validity window must end after it starts" },
    ]);
  });

  it("produces arguments the create mutation accepts", () => {
    expectTypeOf<z.output<ReturnType<typeof discountCodeFormSchema>>>().toExtend<
      Omit<FunctionArgs<typeof api.discountCodes.create>, "eventId">
    >();
  });
});
