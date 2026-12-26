import type { DefaultFunctionArgs, GenericDocument, RegisteredMutation } from "convex/server";
import type { Value } from "convex/values";
import type { MutationCtx } from "@/convex/_generated/server";
import { shouldNeverHappen } from "@/shared/defects";

const INDEX_OPERATORS = ["eq", "gt", "gte", "lt", "lte"] as const;

type IndexOperator = (typeof INDEX_OPERATORS)[number];

type IndexCondition = { operator: IndexOperator; field: string; value: Value | undefined };

type RangeRead = {
  kind: "range";
  table: string;
  index: string | null;
  conditions: IndexCondition[];
};

/** A document a transaction read with `db.get`, or an index range it read with `db.query`; a range with no conditions covers the whole table. */
type DatabaseRead = { kind: "document"; id: string } | RangeRead;

/** A document a transaction inserted, patched, replaced or deleted, with its fields before and after. */
type DatabaseWrite = {
  table: string;
  id: string;
  before: GenericDocument | null;
  after: GenericDocument | null;
};

/** What one transaction read and wrote, as recorded by `recordDatabaseAccess`. */
export type DatabaseAccess = { reads: DatabaseRead[]; writes: DatabaseWrite[] };

type RecordedDatabaseAccess = { ctx: MutationCtx; access: DatabaseAccess };

function isIndexOperator(property: string | symbol): property is IndexOperator {
  return INDEX_OPERATORS.some((operator) => operator === property);
}

function isDocument(value: unknown): value is GenericDocument {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fieldValue(document: GenericDocument, path: string): unknown {
  let value: unknown = document;

  for (const segment of path.split(".")) {
    if (!isDocument(value)) return undefined;

    value = value[segment];
  }

  return value;
}

/** Orders two index values of the same type; this helper compares only strings and numbers, and treats other values as equal. */
function compareIndexValues(left: unknown, right: unknown): number {
  if (typeof left === "number" && typeof right === "number") return left - right;

  if (typeof left !== "string" || typeof right !== "string" || left === right) return 0;

  return left < right ? -1 : 1;
}

function meetsCondition(actual: unknown, { operator, value }: IndexCondition): boolean {
  if (operator === "eq") return actual === value;

  if (actual === undefined || value === undefined || typeof actual !== typeof value) return false;

  const ordered = compareIndexValues(actual, value);

  switch (operator) {
    case "gt":
      return ordered > 0;
    case "gte":
      return ordered >= 0;
    case "lt":
      return ordered < 0;
    case "lte":
      return ordered <= 0;
    default:
      return false;
  }
}

function rangeContains(read: RangeRead, table: string, document: GenericDocument): boolean {
  return (
    read.table === table &&
    read.conditions.every((condition) =>
      meetsCondition(fieldValue(document, condition.field), condition),
    )
  );
}

/** Wraps an index range builder so each `eq`, `gt`, `gte`, `lt` and `lte` it is given is also pushed onto `conditions`. */
function recordingRangeBuilder<Builder extends object>(
  builder: Builder,
  conditions: IndexCondition[],
): Builder {
  return new Proxy(builder, {
    get(target, property, receiver) {
      const original: unknown = Reflect.get(target, property, receiver);

      if (typeof original !== "function" || !isIndexOperator(property)) return original;

      return (field: string, value: Value | undefined) => {
        conditions.push({ operator: property, field, value });

        const next: unknown = Reflect.apply(original, target, [field, value]);

        return typeof next === "object" && next !== null
          ? recordingRangeBuilder(next, conditions)
          : next;
      };
    },
  });
}

/** Wraps a query so the range given to `withIndex` is recorded on `read`. */
function recordingQuery<Query extends object>(query: Query, read: RangeRead): Query {
  return new Proxy(query, {
    get(target, property, receiver) {
      const original: unknown = Reflect.get(target, property, receiver);

      if (typeof original !== "function") return original;

      if (property !== "withIndex") return original.bind(target);

      return (index: string, range?: (builder: object) => unknown) => {
        read.index = index;

        return Reflect.apply(original, target, [
          index,
          range && ((builder: object) => range(recordingRangeBuilder(builder, read.conditions))),
        ]);
      };
    },
  });
}

/**
 * Wraps a mutation context so every `db` read and write it makes is recorded. The code it runs must use the table-first forms, such as `db.get("events", id)`.
 *
 * `convex-test` runs one transaction at a time, so it never shows an optimistic concurrency conflict. Record two transactions with this and pass them to `conflictingWrites` to see whether the second, committing while the first ran, would make the first retry.
 */
export function recordDatabaseAccess(ctx: MutationCtx): RecordedDatabaseAccess {
  const access: DatabaseAccess = { reads: [], writes: [] };
  const { db } = ctx;

  async function currentFields(table: string, id: string): Promise<GenericDocument | null> {
    const get: unknown = Reflect.get(db, "get");

    const document: unknown =
      typeof get === "function" ? await Reflect.apply(get, db, [table, id]) : null;

    return isDocument(document) ? { ...document } : null;
  }

  const recordingDb = new Proxy(db, {
    get(target, property, receiver) {
      const original: unknown = Reflect.get(target, property, receiver);

      if (typeof original !== "function") return original;

      const call = (...args: unknown[]): unknown => Reflect.apply(original, target, args);

      switch (property) {
        case "get":
          return (table: string, id: string) => {
            access.reads.push({ kind: "document", id });

            return call(table, id);
          };

        case "query":
          return (table: string) => {
            const read: RangeRead = { kind: "range", table, index: null, conditions: [] };

            access.reads.push(read);

            const query = call(table);

            return typeof query === "object" && query !== null
              ? recordingQuery(query, read)
              : query;
          };

        case "insert":
          return async (table: string, value: GenericDocument) => {
            const id = String(await call(table, value));

            access.writes.push({ table, id, before: null, after: { ...value } });

            return id;
          };

        case "patch":
        case "replace":
        case "delete":
          return async (table: string, id: string, ...rest: unknown[]) => {
            const before = await currentFields(table, id);

            await call(table, id, ...rest);
            access.writes.push({ table, id, before, after: await currentFields(table, id) });
          };

        default:
          return original.bind(target);
      }
    },
  });

  return { ctx: { ...ctx, db: recordingDb }, access };
}

/** Returns the writes in `writer` that touch a document or index range `reader` read: committed while `reader` ran, each would make it retry. */
export function conflictingWrites(reader: DatabaseAccess, writer: DatabaseAccess): DatabaseWrite[] {
  return writer.writes.filter((write) =>
    reader.reads.some((read) =>
      read.kind === "document"
        ? read.id === write.id
        : [write.before, write.after].some(
            (document) => document !== null && rangeContains(read, write.table, document),
          ),
    ),
  );
}

/**
 * Calls a registered mutation's handler with a context the test supplies, such as one from `recordDatabaseAccess`.
 *
 * @throws {Error} A defect if `convex` no longer keeps the handler on the registered function, or whatever the handler itself throws.
 */
export async function runMutationHandler<Args extends DefaultFunctionArgs>(
  mutation: RegisteredMutation<"internal", Args, unknown>,
  ctx: MutationCtx,
  args: Args,
): Promise<void> {
  const handler: unknown = Reflect.get(mutation, "_handler");

  if (typeof handler !== "function") shouldNeverHappen("Expected a registered mutation handler");

  await Reflect.apply(handler, undefined, [ctx, args]);
}
