// Scratch benchmark module (untracked). Delete after measuring.
import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";

const FIRST = [
  "Lily",
  "Sam",
  "Olivia",
  "Noah",
  "Aroha",
  "Wiremu",
  "Mei",
  "Raj",
  "Ana",
  "Tom",
  "Hemi",
  "Grace",
];
const LAST = [
  "Stewart",
  "Ngata",
  "Chen",
  "Patel",
  "Smith",
  "Brown",
  "Wilson",
  "Taylor",
  "Kumar",
  "Lee",
];

function token(n: number, salt: string) {
  return (salt + n.toString(36).padStart(10, "0") + "xxxxxxxxxxxxxxxxxxxxxxxx").slice(0, 32);
}

export const bulkRegister = internalMutation({
  args: { eventId: v.id("events"), start: v.number(), count: v.number() },
  handler: async (ctx, { eventId, start, count }) => {
    const now = Date.now();
    for (let i = start; i < start + count; i++) {
      const name = `${FIRST[i % FIRST.length]} ${LAST[Math.floor(i / FIRST.length) % LAST.length]} ${i}`;
      const email = `p${i}@example.org`;
      const registrationId = await ctx.db.insert("registrations", {
        eventId,
        attendeeName: name,
        attendeeEmail: email,
        nameSortKey: name.toLowerCase(),
        searchText: `${name} ${email}`,
        fieldValues: {},
        createdDay: 1798243200000,
        updatedAt: now,
      });
      await ctx.db.insert("tickets", {
        registrationId,
        eventId,
        accessToken: token(i, "perf"),
        totpSecret: token(i, "totp"),
        checkIns: {},
        hasCheckIn: false,
        updatedAt: now,
      });
    }
    return null;
  },
});

export const ticketTokens = internalQuery({
  args: { eventId: v.id("events"), n: v.number() },
  handler: async (ctx, { eventId, n }) => {
    const tickets = await ctx.db
      .query("tickets")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .order("desc")
      .take(n);
    return tickets.map((t) => ({ id: t._id, accessToken: t.accessToken }));
  },
});

export const noop = internalQuery({ args: { i: v.number() }, handler: async () => null });

export const readThree = internalQuery({
  args: { i: v.number(), slug: v.string() },
  handler: async (ctx, { slug }) => {
    const event = await ctx.db
      .query("events")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    const org = event ? await ctx.db.get("organizations", event.orgId) : null;
    const fields = event
      ? await ctx.db
          .query("participantFields")
          .withIndex("by_event", (q) => q.eq("eventId", event._id))
          .take(50)
      : [];
    return { event, org, fields };
  },
});
