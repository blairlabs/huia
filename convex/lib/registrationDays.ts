import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { DEFAULT_TIME_ZONE, todayInTimeZone } from "@/shared/time-zone";

/** Return the UTC-midnight millisecond timestamp for the calendar day of `instant` in the Organisation's Time zone (defaulting to `DEFAULT_TIME_ZONE`). */
export async function registrationDayAt(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  instant: number,
): Promise<number> {
  const org = await ctx.db.get("organizations", orgId);

  return todayInTimeZone(org?.timeZone ?? DEFAULT_TIME_ZONE, instant);
}

/** Adjust daily `registrationDays` rollup counts for `orgId` by `delta` for each entry in `days`, deleting rows whose count drops to zero or below. */
export async function countRegistrationDays(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  days: ReadonlyArray<number>,
  delta: 1 | -1,
): Promise<void> {
  const deltas = new Map<number, number>();

  for (const day of days) deltas.set(day, (deltas.get(day) ?? 0) + delta);

  for (const [day, change] of deltas) {
    const row = await ctx.db
      .query("registrationDays")
      .withIndex("by_org_and_day", (q) => q.eq("orgId", orgId).eq("day", day))
      .unique();

    if (!row) {
      if (change > 0) await ctx.db.insert("registrationDays", { orgId, day, count: change });

      continue;
    }

    const count = row.count + change;

    if (count > 0) await ctx.db.patch("registrationDays", row._id, { count });
    else await ctx.db.delete("registrationDays", row._id);
  }
}
