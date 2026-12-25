/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import {
  PUBLIC_ARGS_TOTAL_CHARS,
  PUBLIC_IDENTIFIER_MAX_CHARS,
  PUBLIC_STRING_ARG_MAX_CHARS,
  assertPublicStringArgsBounded,
} from "@/convex/lib/functions";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertHelper,
  insertOrganization,
  insertRegistration,
  insertVerificationCode,
} from "@/convex/test/huiaFixtures.testHelper";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

beforeEach(() => {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function setUpBuilders() {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id });
    const admin = await insertAdmin(ctx, org._id);
    const helper = await insertHelper(ctx, org._id);
    const revoked = await insertAdmin(ctx, org._id);
    await ctx.db.patch("memberships", revoked.membership._id, { status: "inactive" });

    const memberId = await ctx.db.insert("users", {
      subject: "plain-signed-in-user",
      email: "member@example.com",
      name: "Plain User",
      nameCustomized: false,
      avatarCustomized: false,
      updatedAt: Date.now(),
    });

    const otherOrg = await insertOrganization(ctx);
    const outsider = await insertAdmin(ctx, otherOrg._id);

    const { registration, ticket } = await insertRegistration(ctx, {
      event,
      email: "ana@example.com",
    });

    return { org, event, admin, helper, revoked, memberId, outsider, registration, ticket };
  });

  return {
    t,
    ...seeded,
    asAdmin: t.withIdentity({ subject: seeded.admin.user.subject }),
    asHelper: t.withIdentity({ subject: seeded.helper.user.subject }),
    asMember: t.withIdentity({ subject: "plain-signed-in-user" }),
    asRevoked: t.withIdentity({ subject: seeded.revoked.user.subject }),
    asOutsider: t.withIdentity({ subject: seeded.outsider.user.subject }),
  };
}

test("memberQuery, memberMutation, zMemberMutation and memberAction enforce declared permissions", async () => {
  const { t, event, registration, ticket, asAdmin, asHelper, asMember, asRevoked, asOutsider } =
    await setUpBuilders();

  await expect(asAdmin.query(api.organizations.get, {})).resolves.toMatchObject({
    name: "Test Organisation",
  });
  await expect(
    asAdmin.mutation(api.registrations.removeMany, { registrationIds: [] }),
  ).resolves.toBeNull();
  await expect(
    asAdmin.mutation(api.organizations.updateTimeZone, { timeZone: "Europe/London" }),
  ).resolves.toBeNull();
  await expect(
    asAdmin.action(api.registrations.resendConfirmation, { registrationId: registration._id }),
  ).resolves.toEqual({ status: "sent", handoff: "queued" });

  await expect(asHelper.query(api.organizations.get, {})).resolves.toMatchObject({
    name: "Test Organisation",
  });
  await expect(
    asHelper.mutation(api.tickets.checkInByTicketId, { eventId: event._id, ticketId: ticket._id }),
  ).resolves.toMatchObject({ alreadyCheckedIn: false });
  await expect(
    asHelper.mutation(api.tickets.undoCheckIn, { ticketId: ticket._id }),
  ).resolves.toEqual({ undone: true });

  await expect(asHelper.query(api.memberships.listPeople, {})).rejects.toThrow(
    "You do not have permission to perform this action",
  );
  await expect(
    asHelper.mutation(api.registrations.removeMany, { registrationIds: [] }),
  ).rejects.toThrow("You do not have permission to perform this action");
  await expect(
    asHelper.mutation(api.organizations.updateTimeZone, { timeZone: "Not/AZone" }),
  ).rejects.toThrow("You do not have permission to perform this action");
  await expect(
    asHelper.action(api.registrations.resendConfirmation, { registrationId: registration._id }),
  ).rejects.toThrow("You do not have permission to perform this action");

  const nonMembers = [t, asMember, asRevoked, asOutsider];

  for (const caller of nonMembers) {
    await expect(caller.query(api.organizations.get, {})).rejects.toThrow(
      "You do not have access to this organisation",
    );
    await expect(caller.query(api.events.queries.getById, { eventId: event._id })).rejects.toThrow(
      "You do not have access to this organisation",
    );
    await expect(
      caller.mutation(api.registrations.removeMany, { registrationIds: [] }),
    ).rejects.toThrow("You do not have access to this organisation");
    await expect(
      caller.mutation(api.organizations.updateTimeZone, { timeZone: "Not/AZone" }),
    ).rejects.toThrow("You do not have access to this organisation");
    await expect(
      caller.action(api.registrations.resendConfirmation, { registrationId: registration._id }),
    ).rejects.toThrow("You do not have access to this organisation");
  }
});

test("authenticatedMutation allows a signed-in identity without a user row, while userMutation and zUserMutation require a user row", async () => {
  const { t, asMember } = await setUpBuilders();
  const newIdentity = t.withIdentity({ subject: "brand-new-identity" });

  await expect(t.mutation(api.users.ensureCurrent, {})).rejects.toThrow("Not authenticated");
  await expect(t.mutation(api.users.removeAvatar, {})).rejects.toThrow("Not authenticated");
  await expect(t.mutation(api.users.updateProfile, { name: "" })).rejects.toThrow(
    "Not authenticated",
  );

  await expect(newIdentity.mutation(api.users.removeAvatar, {})).rejects.toThrow(
    "Not authenticated",
  );
  await expect(newIdentity.mutation(api.users.updateProfile, { name: "" })).rejects.toThrow(
    "Not authenticated",
  );

  await expect(newIdentity.mutation(api.users.ensureCurrent, {})).resolves.toBeDefined();

  await expect(asMember.mutation(api.users.removeAvatar, {})).resolves.toBeNull();
  await expect(
    asMember.mutation(api.users.updateProfile, { name: "Updated Name" }),
  ).resolves.toBeNull();
});

test("ticketQuery and ticketAction resolve a valid access token and refuse unknown or oversized tokens", async () => {
  const { t, ticket } = await setUpBuilders();
  const overLongToken = "t".repeat(PUBLIC_IDENTIFIER_MAX_CHARS + 1);

  await expect(
    t.query(api.tickets.getByAccessToken, { accessToken: ticket.accessToken }),
  ).resolves.toMatchObject({
    registration: { attendeeEmail: "ana@example.com" },
  });
  await expect(
    t.query(api.tickets.getByAccessToken, { accessToken: "missing" }),
  ).resolves.toBeNull();
  await expect(
    t.query(api.tickets.getByAccessToken, { accessToken: overLongToken }),
  ).rejects.toThrow("Input is too long");

  await expect(
    t.action(api.ticketActions.issueRollingQrPayload, { accessToken: ticket.accessToken }),
  ).resolves.toMatchObject({ payload: expect.any(String) });
  await expect(
    t.action(api.ticketActions.issueRollingQrPayload, { accessToken: "missing" }),
  ).rejects.toThrow("Ticket not found");
  await expect(
    t.action(api.ticketActions.issueRollingQrPayload, { accessToken: overLongToken }),
  ).rejects.toThrow("Input is too long");
});

test("verifiedSubmissionAction verifies the code and bounds string arguments before running the handler", async () => {
  const { t, event } = await setUpBuilders();

  const verification = await insertVerificationCode(t, {
    eventSlug: event.slug,
    email: "visitor@example.com",
  });

  await expect(
    t.action(api.registrations.register, {
      eventSlug: event.slug,
      attendeeName: "Visitor",
      attendeeEmail: "visitor@example.com",
      answers: {},
      verificationCode: "000000",
      verificationRequest: verification.verificationRequest,
    }),
  ).resolves.toMatchObject({ kind: "code-rejected" });

  await expect(
    t.action(api.registrations.register, {
      eventSlug: "e".repeat(PUBLIC_IDENTIFIER_MAX_CHARS + 1),
      attendeeName: "Visitor",
      attendeeEmail: "visitor@example.com",
      answers: {},
      ...verification,
    }),
  ).rejects.toThrow("Input is too long");

  await expect(
    t.action(api.registrations.register, {
      eventSlug: event.slug,
      attendeeName: "N".repeat(PUBLIC_STRING_ARG_MAX_CHARS + 1),
      attendeeEmail: "visitor@example.com",
      answers: {},
      ...verification,
    }),
  ).rejects.toThrow("Input is too long");

  await expect(
    t.action(api.registrations.register, {
      eventSlug: event.slug,
      attendeeName: "Visitor",
      attendeeEmail: "visitor@example.com",
      answers: {
        a: "x".repeat(9_000),
        b: "x".repeat(9_000),
        c: "x".repeat(9_000),
        d: "x".repeat(9_000),
      },
      ...verification,
    }),
  ).rejects.toThrow("Input is too long");

  await expect(
    t.action(api.registrations.register, {
      eventSlug: event.slug,
      attendeeName: "Visitor",
      attendeeEmail: "not-an-email",
      answers: {},
      ...verification,
    }),
  ).rejects.toThrow("A valid email is required");

  await expect(
    t.action(api.registrations.register, {
      eventSlug: event.slug,
      attendeeName: "Visitor",
      attendeeEmail: "visitor@example.com",
      answers: {},
      ...verification,
    }),
  ).resolves.toMatchObject({ kind: "registered" });
});

test("publicQuery, publicMutation and publicAction allow anonymous callers and bound string arguments", async () => {
  const { t, event } = await setUpBuilders();
  const overLong = "a".repeat(PUBLIC_STRING_ARG_MAX_CHARS + 1);

  await expect(
    t.query(api.events.queries.getPublic, { eventSlug: event.slug }),
  ).resolves.toMatchObject({
    event: { slug: event.slug },
  });
  await expect(t.query(api.events.queries.getPublic, { eventSlug: overLong })).rejects.toThrow(
    "Input is too long",
  );

  await expect(t.mutation(api.verificationCodes.altchaChallenge, {})).resolves.toMatchObject({
    signature: expect.any(String),
  });

  await expect(
    t.action(api.checkouts.actions.reconcilePayment, { stripeSessionId: "not-a-stripe-session" }),
  ).resolves.toBe("unavailable");
  await expect(
    t.action(api.checkouts.actions.reconcilePayment, { stripeSessionId: overLong }),
  ).rejects.toThrow("Input is too long");
});

test("assertPublicStringArgsBounded rejects oversized keys, values, nested arrays and total length", () => {
  expect(() => assertPublicStringArgsBounded({ ok: "hello", nested: ["a", "b"] })).not.toThrow();
  expect(() =>
    assertPublicStringArgsBounded({ big: "x".repeat(PUBLIC_STRING_ARG_MAX_CHARS + 1) }),
  ).toThrow("Input is too long");
  expect(() =>
    assertPublicStringArgsBounded({
      ["k".repeat(PUBLIC_IDENTIFIER_MAX_CHARS + 1)]: "x",
    }),
  ).toThrow("Input is too long");
  expect(() =>
    assertPublicStringArgsBounded({
      list: Array.from({ length: 4 }, () => "x".repeat(Math.ceil(PUBLIC_ARGS_TOTAL_CHARS / 4) + 1)),
    }),
  ).toThrow("Input is too long");
});

test("localDevQuery and localDevMutation allow local deployments and block cloud deployments", async () => {
  const { t } = await setUpBuilders();

  await expect(t.query(api.dev.outbox.list, {})).resolves.toEqual([]);
  await expect(t.mutation(api.dev.outbox.clear, {})).resolves.toBeNull();

  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");

  await expect(t.query(api.dev.outbox.list, {})).resolves.toBeNull();
  await expect(t.mutation(api.dev.outbox.clear, {})).rejects.toThrow(
    "The dev outbox only exists on a local Convex backend",
  );
});
