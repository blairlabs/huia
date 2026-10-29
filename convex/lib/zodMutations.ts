import { zCustomMutation } from "convex-helpers/server/zod4";
import { NoOp } from "convex-helpers/server/customFunctions";
import { mutation } from "../_generated/server";

export const zMutation = zCustomMutation(mutation, NoOp);
