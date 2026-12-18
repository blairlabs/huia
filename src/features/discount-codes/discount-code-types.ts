import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

/** Discount Code as returned by the Event's list query. */
export type DiscountCode = FunctionReturnType<
  typeof api.discountCodes.listForEvent
>["rows"][number];
