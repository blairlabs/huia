import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";

export type Member = FunctionReturnType<typeof api.memberships.listForOrg>["rows"][number];
