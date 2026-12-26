import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { DEFAULT_TIME_ZONE, todayInTimeZone } from "@/shared/time-zone";

/**
 * Number of `registrationDays` rows one Organisation day's count is split across.
 *
 * Every Registration in the Organisation writes its day's count, so a single row per day made concurrent Registrations on different Events conflict and fail.
 * More shards conflict less but cost the dashboard's daily chart more reads. Lowering it leaves rows in the removed shards, which the read limit in `dailyRegistrationsForOrg` would no longer allow for.
 */
export const REGISTRATION_DAY_SHARDS = 8;

/** Picks the `registrationDays` shard a new Registration counts in, to store as its `createdDayShard`. */
export function pickRegistrationDayShard(): number {
  const [byte = 0] = crypto.getRandomValues(new Uint8Array(1));

  return byte % REGISTRATION_DAY_SHARDS;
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

/**
 * Adjusts the daily `registrationDays` rollup for `orgId` by `delta` for each of `registrations`, deleting rows whose count drops to zero or below.
 *
 * A Registration counted before the rollup was sharded has no `createdDayShard`, which matches the day's row with no `shard`.
 */
export async function countRegistrationDays(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  registrations: ReadonlyArray<Pick<Doc<"registrations">, "createdDay" | "createdDayShard">>,
  delta: 1 | -1,
): Promise<void> {
  const changes = new Map<string, { day: number; shard: number | undefined; change: number }>();

  for (const { createdDay: day, createdDayShard: shard } of registrations) {
    const key = `${day}:${shard}`;

    changes.set(key, { day, shard, change: (changes.get(key)?.change ?? 0) + delta });
  }

  for (const { day, shard, change } of changes.values()) {
    const row = await ctx.db
      .query("registrationDays")
      .withIndex("by_org_and_day_and_shard", (q) =>
        q.eq("orgId", orgId).eq("day", day).eq("shard", shard),
      )
      .unique();

    if (!row) {
      if (change > 0) await ctx.db.insert("registrationDays", { orgId, day, shard, count: change });

      continue;
    }

    const count = row.count + change;

    if (count > 0) await ctx.db.patch("registrationDays", row._id, { count });
    else await ctx.db.delete("registrationDays", row._id);
  }
}
