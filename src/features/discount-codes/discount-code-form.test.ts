import type { FunctionArgs } from "convex/server";
import type { StandardSchemaV1 } from "effect/StandardSchema";
import { describe, expect, expectTypeOf, it } from "vite-plus/test";
import type { api } from "@/convex/_generated/api";
import {
  discountCodeFormSchema,
  formStateForCode,
} from "@/features/discount-codes/discount-code-form";
import { asId } from "@/lib/ids";
import { parseValidated } from "@/lib/schema-validator";
import { DISCOUNT_CODE_MIN_LENGTH, generateDiscountCode } from "@/shared/discount-codes";

const TICKET_PRICE_CENTS = 2_500;

function issuesFor(values: Partial<ReturnType<typeof formStateForCode>>) {
  const result = discountCodeFormSchema(TICKET_PRICE_CENTS)["~standard"].validate({
    ...formStateForCode(),
    code: "SUMMERSALE",
    value: "20",
    ...values,
  });

  if (result instanceof Promise) throw new TypeError("Expected synchronous validation");

  return result.issues ?? [];
}

describe("discountCodeFormSchema", () => {
  it("rejects a code shorter than the minimum length", () => {
    expect(issuesFor({ code: " save10 " })).toEqual([
      { path: ["code"], message: `Code must be at least ${DISCOUNT_CODE_MIN_LENGTH} characters` },
    ]);
  });

  it("rejects a code with characters outside letters, numbers, - and _", () => {
    expect(issuesFor({ code: "summer sale" })).toEqual([
      { path: ["code"], message: "Code can only use letters, numbers, - and _" },
    ]);
  });

  it("accepts a generated code", () => {
    expect(issuesFor({ code: generateDiscountCode() })).toEqual([]);
  });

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
      parseValidated(discountCodeFormSchema(TICKET_PRICE_CENTS), {
        ...formStateForCode(),
        code: " summer_sale ",
        type: "amount",
        value: "5.00",
        maxUses: "3",
      }),
    ).toEqual({
      code: "SUMMER_SALE",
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

  it.each([
    ["", "Value is required"],
    ["-", "Enter a number"],
    ["-1", "Enter a number of 0 or more"],
    ["1e2", "Enter a number"],
    ["0", "Amount must be between $0.01 and the ticket price"],
    ["0.004", "Amount must be between $0.01 and the ticket price"],
  ])("never saves the amount %j as a free discount", (value, message) => {
    expect(issuesFor({ type: "amount", value })).toEqual([{ path: ["value"], message }]);
  });

  it("saves an amount of 0.4 as 40 cents", () => {
    expect(
      parseValidated(discountCodeFormSchema(TICKET_PRICE_CENTS), {
        ...formStateForCode(),
        code: "summersale",
        type: "amount",
        value: "0.4",
      }).value,
    ).toBe(40);
  });

  it.each([
    ["1.5", "Enter a whole number"],
    ["1e2", "Enter a number"],
    ["101", "Enter a whole percent between 1 and 100"],
  ])("shows a field error for the percent %j", (value, message) => {
    expect(issuesFor({ type: "percent", value })).toEqual([{ path: ["value"], message }]);
  });

  it.each(["-", "-1", "1e2"])("shows a field error for the maxUses %j", (maxUses) => {
    expect(issuesFor({ maxUses })).toEqual([
      { path: ["maxUses"], message: "Max uses must be a whole number of at least 1" },
    ]);
  });

  it("rejects a validity window that ends before it starts on the end field", () => {
    expect(issuesFor({ validFrom: "2026-11-02T10:00", validUntil: "2026-11-01T10:00" })).toEqual([
      { path: ["validUntil"], message: "The validity window must end after it starts" },
    ]);
  });

  it("shows a blank form's code and value errors together", () => {
    expect(issuesFor({ code: "", value: "" })).toEqual([
      { path: ["code"], message: "Code is required" },
      { path: ["code"], message: `Code must be at least ${DISCOUNT_CODE_MIN_LENGTH} characters` },
      { path: ["code"], message: "Code can only use letters, numbers, - and _" },
      { path: ["value"], message: "Value is required" },
    ]);
  });

  it("shows every field's error at once when each input can be parsed", () => {
    expect(
      issuesFor({
        code: "a",
        value: "101",
        maxUses: "0",
        validFrom: "2026-11-02T10:00",
        validUntil: "2026-11-01T10:00",
      }),
    ).toEqual([
      { path: ["code"], message: `Code must be at least ${DISCOUNT_CODE_MIN_LENGTH} characters` },
      { path: ["maxUses"], message: "Max uses must be a whole number of at least 1" },
      { path: ["validUntil"], message: "The validity window must end after it starts" },
      { path: ["value"], message: "Enter a whole percent between 1 and 100" },
    ]);
  });

  it.each([
    ["validFrom", "The validity window start must be a valid date and time"],
    ["validUntil", "The validity window end must be a valid date and time"],
  ])("rejects a %s that isn't a date", (field, message) => {
    expect(issuesFor({ [field]: "tomorrow" })).toEqual([{ path: [field], message }]);
  });

  it("checks the value and the window only once every input can be read", () => {
    expect(
      issuesFor({
        code: "a",
        value: "101",
        maxUses: "0",
        validFrom: "tomorrow",
        validUntil: "2026-11-01T10:00",
      }),
    ).toEqual([
      { path: ["code"], message: `Code must be at least ${DISCOUNT_CODE_MIN_LENGTH} characters` },
      { path: ["maxUses"], message: "Max uses must be a whole number of at least 1" },
      {
        path: ["validFrom"],
        message: "The validity window start must be a valid date and time",
      },
    ]);
  });

  it("keeps the seconds of a date the form didn't change", () => {
    const validFrom = Date.parse("2026-11-01T10:00:12.345Z");

    const code = {
      _id: asId<"discountCodes">("code"),
      _creationTime: 0,
      eventId: asId<"events">("event"),
      code: "SUMMERSALE",
      type: "percent" as const,
      value: 20,
      validFrom,
      usedCount: 0,
      active: true,
      updatedAt: 0,
    };

    expect(
      parseValidated(discountCodeFormSchema(TICKET_PRICE_CENTS, code), formStateForCode(code))
        .validFrom,
    ).toBe(validFrom);
  });

  it("produces arguments the create mutation accepts", () => {
    expectTypeOf<
      StandardSchemaV1.InferOutput<ReturnType<typeof discountCodeFormSchema>>
    >().toExtend<Omit<FunctionArgs<typeof api.discountCodes.create>, "eventId">>();
  });
});
