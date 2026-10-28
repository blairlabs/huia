import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

export type DiscountCode = FunctionReturnType<
  typeof api.discountCodes.listForEvent
>["rows"][number];
