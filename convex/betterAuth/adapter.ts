import { createApi } from "@convex-dev/better-auth";
import { createAuthSchemaOptions } from "@/convex/auth";
import schema from "@/convex/betterAuth/schema";

/** Better Auth Convex component CRUD, atomic consume, and atomic increment endpoints bound to the auth schema. */
export const {
  /** Better Auth component mutation that checks unique constraints, inserts a record, then runs any `onCreateHandle` on it. */
  create,
  /** Better Auth component query that returns the first record matching the model and filter criteria, or `null`. */
  findOne,
  /** Better Auth component query that returns a paginated list of records matching the model, filters, and sort order. */
  findMany,
  /** Better Auth component mutation that patches the first matching record and returns it, or `null` when none matches. */
  updateOne,
  /** Better Auth component mutation that patches one paginated batch of matching records and returns `isDone`, `continueCursor`, and the updated count and IDs. */
  updateMany,
  /** Better Auth component mutation that deletes the first matching record and returns it, or `null` when none matches. */
  deleteOne,
  /** Better Auth component mutation that deletes one paginated batch of matching records and returns `isDone`, `continueCursor`, and the deleted count and IDs. */
  deleteMany,
  /** Better Auth component mutation that atomically reads and deletes at most one matching record, returning it or `null`. */
  consumeOne,
  /** Better Auth component mutation that atomically increments numeric fields and applies optional field updates on one matching record, or returns `null`. */
  incrementOne,
} = createApi(schema, createAuthSchemaOptions);
