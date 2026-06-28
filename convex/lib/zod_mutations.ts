import { zCustomMutation } from "convex-helpers/server/zod4";
import { NoOp } from "convex-helpers/server/customFunctions";
import { mutation } from "../_generated/server";

/** Zod-validated public mutations (used by printables badge template save). */
export const zMutation = zCustomMutation(mutation, NoOp);
