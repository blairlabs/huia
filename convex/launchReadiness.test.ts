/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
} from "@/convex/test/lecternFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function setUpAccess() {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id });
    const admin = await insertAdmin(ctx, org._id);
    const revoked = await insertAdmin(ctx, org._id);
    await ctx.db.patch("memberships", revoked.membership._id, { status: "inactive" });
    const otherOrg = await insertOrganization(ctx);
    const outsider = await insertAdmin(ctx, otherOrg._id);
    const { registration, ticket } = await insertRegistration(ctx, { event });

    return { event, admin, revoked, outsider, registration, ticket };
  });

  return { t, ...seeded };
}

test.each(["anonymous", "unrecognised", "revoked", "other-organisation"] as const)(
  "%s cannot read participant data or change check-in state",
  async (caller) => {
    const { t, event, revoked, outsider, registration, ticket } = await setUpAccess();

    const client =
      caller === "anonymous"
        ? t
        : t.withIdentity({
            subject:
              caller === "revoked"
                ? revoked.user.subject
                : caller === "other-organisation"
                  ? outsider.user.subject
                  : "unrecognised-user",
          });

    await expect(
      client.query(api.registrations.listForEvent, { eventId: event._id }),
    ).rejects.toThrow("You do not have access to this organisation");
    await expect(
      client.query(api.registrations.exportPage, {
        eventId: event._id,
        paginationOpts: { numItems: 200, cursor: null },
      }),
    ).rejects.toThrow("You do not have access to this organisation");
    await expect(client.query(api.waitlist.listForEvent, { eventId: event._id })).rejects.toThrow(
      "You do not have access to this organisation",
    );
    await expect(
      client.query(api.communications.campaigns.listForEvent, { eventId: event._id }),
    ).rejects.toThrow("You do not have access to this organisation");
    await expect(
      client.mutation(api.tickets.checkInByTicketId, {
        eventId: event._id,
        ticketId: ticket._id,
      }),
    ).rejects.toThrow("You do not have access to this organisation");
    await expect(
      client.mutation(api.registrations.removeMany, { registrationIds: [registration._id] }),
    ).rejects.toThrow("You do not have access to this organisation");

    const remaining = await t.run(async (ctx) => ({
      registration: await ctx.db.get("registrations", registration._id),
      ticket: await ctx.db.get("tickets", ticket._id),
      event: await ctx.db.get("events", event._id),
    }));

    expect(remaining.registration).not.toBeNull();
    expect(remaining.ticket?.checkIn).toEqual({ kind: "not-checked-in" });
    expect(remaining.event?.registeredCount).toBe(1);
    expect(remaining.event?.checkedInCount).toBe(0);
  },
);

test("revoking an organiser blocks their next request without changing their identity", async () => {
  const { t, event, admin, ticket } = await setUpAccess();
  const client = t.withIdentity({ subject: admin.user.subject });

  await expect(
    client.query(api.registrations.listForEvent, { eventId: event._id }),
  ).resolves.toMatchObject({ total: 1 });
  await t.run(async (ctx) => {
    await ctx.db.patch("memberships", admin.membership._id, { status: "inactive" });
  });
  await expect(
    client.query(api.registrations.listForEvent, { eventId: event._id }),
  ).rejects.toThrow("You do not have access to this organisation");
  await expect(
    client.mutation(api.tickets.checkInByTicketId, { eventId: event._id, ticketId: ticket._id }),
  ).rejects.toThrow("You do not have access to this organisation");
});

test("30 organisers can list and check in a 200-participant event without losing ticket state", async () => {
  const t = convexTest(schema, modules);

  const { event, organisers, participants } = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const seededEvent = await insertEvent(ctx, { orgId: org._id, capacity: 200 });
    const admins = [];
    const registrations = [];

    for (let index = 0; index < 30; index += 1) {
      admins.push(await insertAdmin(ctx, org._id));
    }

    for (let index = 0; index < 200; index += 1) {
      registrations.push(await insertRegistration(ctx, { event: seededEvent }));
    }

    return { event: seededEvent, organisers: admins, participants: registrations };
  });

  for (const organiser of organisers) {
    const rows = await t
      .withIdentity({ subject: organiser.user.subject })
      .query(api.registrations.listForEvent, { eventId: event._id });

    expect(rows.total).toBe(200);
    expect(rows.truncated).toBe(false);
    expect(rows.rows).toHaveLength(200);
    expect(rows.rows.every((row) => row.ticket?.registrationId === row._id)).toBe(true);
  }

  for (const [index, participant] of participants.entries()) {
    const organiser = organisers[index % organisers.length];
    const client = t.withIdentity({ subject: organiser.user.subject });
    const args = { eventId: event._id, ticketId: participant.ticket._id };

    await expect(client.mutation(api.tickets.checkInByTicketId, args)).resolves.toMatchObject({
      alreadyCheckedIn: false,
    });
    await expect(client.mutation(api.tickets.checkInByTicketId, args)).resolves.toMatchObject({
      alreadyCheckedIn: true,
    });
  }

  const updated = await t.run((ctx) => ctx.db.get("events", event._id));

  expect(updated?.registeredCount).toBe(200);
  expect(updated?.checkedInCount).toBe(200);
});

test("cloud deployments block development mailbox and destructive seed operations", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://launch-test.convex.cloud");

  try {
    const { t, event } = await setUpAccess();

    await expect(t.query(api.dev.outbox.list, {})).resolves.toBeNull();
    await expect(t.mutation(api.dev.outbox.clear, {})).rejects.toThrow(
      "The dev outbox only exists on a local Convex backend",
    );
    await expect(t.action(internal.dev.seed.reset, {})).rejects.toThrow(
      "Dev seed functions only run on a local Convex backend",
    );
    await expect(t.run((ctx) => ctx.db.get("events", event._id))).resolves.not.toBeNull();
  } finally {
    vi.unstubAllEnvs();
  }
});
