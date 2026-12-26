import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { DEFAULT_TIME_ZONE, todayInTimeZone } from "@/shared/time-zone";

/**
 * Number of `registrationDays` rows one Organisation day's count is split across.
 * Every Registration in the Organisation writes its day's count, so a single row per day made concurrent Registrations on different Events conflict and fail.
 * More shards conflict less but cost the dashboard's daily chart more reads. Lowering it leaves rows in the removed shards, which the read limit in `dailyRegistrationsForOrg` would no longer allow for.
 */
export const REGISTRATION_DAY_SHARDS = 8;

/** Return the `registrationDays` shard a Registration counts in: a 32-bit FNV-1a hash of its id, so deleting it decrements the row its insert incremented. */
export function registrationDayShard(registrationId: Id<"registrations">): number {
  let hash = 0x81_1c_9d_c5;

  for (let index = 0; index < registrationId.length; index += 1) {
    hash ^= registrationId.charCodeAt(index);
    hash = Math.imul(hash, 0x01_00_01_93);
  }

  return (hash >>> 0) % REGISTRATION_DAY_SHARDS;
}

/** Return the UTC-midnight millisecond timestamp for the calendar day of `instant` in the Organisation's Time zone (defaulting to `DEFAULT_TIME_ZONE`). */
export async function registrationDayAt(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  instant: number,
): Promise<number> {
  const org = await ctx.db.get("organizations", orgId);

  return todayInTimeZone(org?.timeZone ?? DEFAULT_TIME_ZONE, instant);
}

/** Adjust the daily `registrationDays` rollup for `orgId` by `delta` for each of `registrations`, in the shard of each Registration, deleting rows whose count drops to zero. */
export async function countRegistrationDays(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  registrations: ReadonlyArray<Pick<Doc<"registrations">, "_id" | "createdDay">>,
  delta: 1 | -1,
): Promise<void> {
  const changes = new Map<string, { day: number; shard: number; change: number }>();

  for (const { _id, createdDay } of registrations) {
    const shard = registrationDayShard(_id);
    const key = `${createdDay}:${shard}`;
    const entry = changes.get(key) ?? { day: createdDay, shard, change: 0 };

    entry.change += delta;
    changes.set(key, entry);
  }

  for (const { day, shard, change } of changes.values()) {
    const row = await ctx.db
      .query("registrationDays")
      .withIndex("by_org_and_day_and_shard", (q) =>
        q.eq("orgId", orgId).eq("day", day).eq("shard", shard),
      )
      .unique();

    if (change > 0) {
      if (row) await ctx.db.patch("registrationDays", row._id, { count: row.count + change });
      else await ctx.db.insert("registrationDays", { orgId, day, shard, count: change });

      continue;
    }

    const remaining = await takeFromRow(ctx, row, -change);

    if (remaining > 0) await takeFromOtherShards(ctx, orgId, day, remaining);
  }
}

/** Subtract up to `amount` from `row`'s count, deleting it at zero, and return how much is left to subtract. */
async function takeFromRow(
  ctx: MutationCtx,
  row: Doc<"registrationDays"> | null,
  amount: number,
): Promise<number> {
  if (!row) return amount;

  const taken = Math.min(row.count, amount);

  if (row.count > taken)
    await ctx.db.patch("registrationDays", row._id, { count: row.count - taken });
  else await ctx.db.delete("registrationDays", row._id);

  return amount - taken;
}

/**
 * Subtract `amount` from the other rows of `day`. A Registration counted before the rollup was sharded is in the day's row with no `shard`,
 * so deleting it finds nothing in its own shard; taking the count from the day's other rows keeps the day's total exact.
 */
async function takeFromOtherShards(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  day: number,
  amount: number,
): Promise<void> {
  let remaining = amount;

  const rows = await ctx.db
    .query("registrationDays")
    .withIndex("by_org_and_day_and_shard", (q) => q.eq("orgId", orgId).eq("day", day))
    .take(REGISTRATION_DAY_SHARDS + 1);

  for (const row of rows) {
    if (remaining === 0) return;

    remaining = await takeFromRow(ctx, row, remaining);
  }
}
