import type { FunctionArgs } from "convex/server";
import { describe, expect, expectTypeOf, it } from "vite-plus/test";
import type { z } from "zod";
import type { api } from "@/convex/_generated/api";
import { asId } from "@/lib/ids";
import {
  discountCodeFormSchema,
  formStateForCode,
} from "@/features/discount-codes/discount-code-form";
import type { DiscountCode } from "@/features/discount-codes/discount-code-types";
import { DISCOUNT_CODE_MIN_LENGTH, generateDiscountCode } from "@/shared/discount-codes";

const TICKET_PRICE_CENTS = 2_500;

const EARLY_BIRD: DiscountCode = {
  _id: asId<"discountCodes">("k57stored00000000000000000000"),
  _creationTime: 0,
  eventId: asId<"events">("j57event0000000000000000000000"),
  code: "EARLY BIRD",
  type: "percent",
  value: 10,
  maxUses: 10,
  usedCount: 0,
  active: true,
  updatedAt: 0,
};

function issuesFor(values: Partial<ReturnType<typeof formStateForCode>>, stored?: DiscountCode) {
  const result = discountCodeFormSchema(TICKET_PRICE_CENTS, stored).safeParse({
    ...formStateForCode(stored),
    code: "SUMMERSALE",
    value: "20",
    ...values,
  });

  return result.success ? [] : result.error.issues.map(({ path, message }) => ({ path, message }));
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

  it("saves an unrelated edit of a stored code containing spaces without renaming it", () => {
    const parsed = discountCodeFormSchema(TICKET_PRICE_CENTS, EARLY_BIRD).parse({
      ...formStateForCode(EARLY_BIRD),
      maxUses: "20",
    });

    expect(parsed.code).toBe("EARLY BIRD");
    expect(parsed.maxUses).toBe(20);
  });

  it("rejects renaming a stored code containing spaces to another code with a space", () => {
    expect(issuesFor({ code: "SUMMER SALE" }, EARLY_BIRD)).toEqual([
      { path: ["code"], message: "Code can only use letters, numbers, - and _" },
    ]);
  });

  it("keeps the strict rule for a rename without spaces", () => {
    expect(
      discountCodeFormSchema(TICKET_PRICE_CENTS, EARLY_BIRD).parse({
        ...formStateForCode(EARLY_BIRD),
        code: " summer_sale ",
      }).code,
    ).toBe("SUMMER_SALE");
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
      discountCodeFormSchema(TICKET_PRICE_CENTS).parse({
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
      discountCodeFormSchema(TICKET_PRICE_CENTS).parse({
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

  it("produces arguments the create mutation accepts", () => {
    expectTypeOf<z.output<ReturnType<typeof discountCodeFormSchema>>>().toExtend<
      Omit<FunctionArgs<typeof api.discountCodes.create>, "eventId">
    >();
  });
});
