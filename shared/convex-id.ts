import { Schema, SchemaAST } from "effect";
import type { Id, TableNames } from "@/convex/_generated/dataModel";

const CONVEX_ID_TABLE = "convexIdTable";

function isIdString<Table extends TableNames>(value: unknown): value is Id<Table> {
  return typeof value === "string";
}

/** Schema for a document ID of `table`. Decoding only checks for a string; the Convex validator that `schemaMutations.ts` derives from it checks the table. */
export function convexIdSchema<Table extends TableNames>(table: Table) {
  return Schema.declare(isIdString<Table>, {
    expected: `an ID for table "${table}"`,
    [CONVEX_ID_TABLE]: table,
  });
}

/** Returns the table a `convexIdSchema` node refers to, or `undefined` for any other schema. */
export const convexIdTable = SchemaAST.resolveAt<TableNames>(CONVEX_ID_TABLE);
