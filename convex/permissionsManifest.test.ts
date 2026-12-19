/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import type { Value } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { MCP_SESSION_ONLY_PERMISSIONS } from "@/convex/lib/auth";
import schema from "@/convex/schema";
import { registerBetterAuth } from "@/convex/test/betterAuth";
import {
  insertAdmin,
  insertEvent,
  insertHelper,
  insertOrganization,
  insertRegistration,
  richTextDoc,
} from "@/convex/test/huiaFixtures";
import type { TestConvexApp } from "@/convex/test/huiaFixtures";
import { APP_URL } from "@/convex/test/mcpOAuth";
import { MCP_SESSION_ONLY_MESSAGE, mcpIssuerUrl } from "@/shared/mcp";
import { hasPermission } from "@/shared/permissions";
import type { Permission } from "@/shared/permissions";

const convexModules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const authModules = import.meta.glob("./betterAuth/**/*.ts");

type RegisteredConvexFn = {
  isPublic?: boolean;
  isQuery?: boolean;
  isMutation?: boolean;
  isAction?: boolean;
  exportArgs?: () => string;
};

const publicModules = import.meta.glob<Record<string, RegisteredConvexFn>>(
  [
    "./**/*.ts",
    "!./**/*.test.ts",
    "!./_generated/**",
    "!./betterAuth/**",
    "!./test/**",
    "!./lib/**",
    "!./convex.config.ts",
    "!./auth.config.ts",
    "!./schema.ts",
    "!./http.ts",
    "!./crons.ts",
  ],
  { eager: true },
);

type ManifestEntry =
  | { readonly kind: "member"; readonly permission: Permission; readonly sessionOnly?: true }
  | { readonly kind: "user" }
  | { readonly kind: "authenticated" }
  | { readonly kind: "ticket" }
  | { readonly kind: "verified-submission" }
  | { readonly kind: "public" }
  | { readonly kind: "local-dev" };

const PUBLIC_FUNCTION_MANIFEST = {
  "allowlist:getSettings": { kind: "member", permission: "allowlist:manage" },
  "allowlist:regenerateSecret": { kind: "member", permission: "allowlist:manage" },
  "allowlist:test": { kind: "member", permission: "allowlist:manage" },
  "allowlist:update": { kind: "member", permission: "allowlist:manage" },
  "analytics:dailyRegistrationsForOrg": { kind: "member", permission: "analytics:read" },
  "analytics:forEvent": { kind: "member", permission: "analytics:read" },
  "auditLog:beginOperation": { kind: "member", permission: "org:read" },
  "auditLog:finishOperation": { kind: "member", permission: "org:read" },
  "auditLog:filterOptions": { kind: "member", permission: "audit-log:read" },
  "auditLog:listTargets": { kind: "member", permission: "audit-log:read" },
  "auditLog:listPage": { kind: "member", permission: "audit-log:read" },
  "auth:signInOptions": { kind: "public" },
  "badges:addSponsorLogo": { kind: "member", permission: "badges:manage" },
  "badges:cleanupSponsorLogoUpload": { kind: "member", permission: "badges:manage" },
  "badges:generateSponsorUploadUrl": { kind: "member", permission: "badges:manage" },
  "badges:getBadgeForCheckIn": { kind: "member", permission: "badges:reprint" },
  "badges:getTemplate": { kind: "member", permission: "badges:manage" },
  "badges:registerSponsorLogoStorage": { kind: "member", permission: "badges:manage" },
  "badges:removeSponsorLogo": { kind: "member", permission: "badges:manage" },
  "badges:reorderSponsorLogos": { kind: "member", permission: "badges:manage" },
  "badges:saveTemplate": { kind: "member", permission: "badges:manage" },
  "checkouts/actions:createCheckout": { kind: "verified-submission" },
  "checkouts/actions:reconcilePayment": { kind: "public" },
  "checkouts/disputes:decideDisputedTicket": { kind: "member", permission: "participants:manage" },
  "checkouts/disputes:disputedTicket": { kind: "member", permission: "participants:read" },
  "checkouts/disputes:listPage": { kind: "member", permission: "participants:read" },
  "checkouts/lifecycle:refundFailuresForEvent": { kind: "member", permission: "payments:read" },
  "checkouts/lifecycle:statusBySession": { kind: "public" },
  "checkouts/receipts:receiptUrlForPayment": { kind: "member", permission: "payments:read" },
  "checkouts/receipts:receiptUrlForTicket": { kind: "ticket" },
  "communications/campaignSend:sendTest": { kind: "member", permission: "campaigns:manage" },
  "communications/campaigns:cancelScheduled": { kind: "member", permission: "campaigns:manage" },
  "communications/campaigns:composeData": { kind: "member", permission: "campaigns:manage" },
  "communications/campaigns:createAndSend": { kind: "member", permission: "campaigns:manage" },
  "communications/campaigns:getCampaign": { kind: "member", permission: "campaigns:manage" },
  "communications/campaigns:getCampaignBreadcrumb": {
    kind: "member",
    permission: "campaigns:manage",
  },
  "communications/campaigns:listDeliveries": { kind: "member", permission: "campaigns:manage" },
  "communications/campaigns:listForEvent": { kind: "member", permission: "campaigns:manage" },
  "communications/campaigns:listPage": { kind: "member", permission: "campaigns:manage" },
  "communications/campaigns:sendScheduledNow": { kind: "member", permission: "campaigns:manage" },
  "dev/outbox:clear": { kind: "local-dev" },
  "dev/outbox:get": { kind: "local-dev" },
  "dev/outbox:list": { kind: "local-dev" },
  "dev/outbox:simulateProblem": { kind: "local-dev" },
  "discountCodes:create": { kind: "member", permission: "discounts:manage" },
  "discountCodes:listForEvent": { kind: "member", permission: "discounts:manage" },
  "discountCodes:listPage": { kind: "member", permission: "discounts:manage" },
  "discountCodes:remove": { kind: "member", permission: "discounts:manage" },
  "discountCodes:removeMany": { kind: "member", permission: "discounts:manage" },
  "discountCodes:setActiveMany": { kind: "member", permission: "discounts:manage" },
  "discountCodes:toggleActive": { kind: "member", permission: "discounts:manage" },
  "discountCodes:update": { kind: "member", permission: "discounts:manage" },
  "events/checkInSessions:create": { kind: "member", permission: "events:manage" },
  "events/checkInSessions:remove": { kind: "member", permission: "events:manage" },
  "events/checkInSessions:rename": { kind: "member", permission: "events:manage" },
  "events/checkInSessions:reorder": { kind: "member", permission: "events:manage" },
  "events/checkInSessions:setActive": { kind: "member", permission: "events:manage" },
  "events/edit:create": { kind: "member", permission: "events:manage" },
  "events/edit:duplicate": { kind: "member", permission: "events:manage" },
  "events/edit:regeneratePreviewToken": { kind: "member", permission: "events:manage" },
  "events/edit:update": { kind: "member", permission: "events:manage" },
  "events/images:cleanupImageUpload": { kind: "member", permission: "events:manage" },
  "events/images:generateImageUploadUrl": { kind: "member", permission: "events:manage" },
  "events/images:registerImageStorage": { kind: "member", permission: "events:manage" },
  "events/images:removeImage": { kind: "member", permission: "events:manage" },
  "events/images:setImage": { kind: "member", permission: "events:manage" },
  "events/lifecycle:remove": { kind: "member", permission: "events:manage" },
  "events/lifecycle:setStatus": { kind: "member", permission: "events:manage" },
  "events/queries:getById": { kind: "member", permission: "events:read" },
  "events/queries:getPreview": { kind: "public" },
  "events/queries:getPublic": { kind: "public" },
  "events/queries:listForOrg": { kind: "member", permission: "events:read" },
  "events/queries:listPage": { kind: "member", permission: "events:read" },
  "events/queries:workingSetForOrg": { kind: "member", permission: "events:read" },
  "geocoding:search": { kind: "member", permission: "events:manage" },
  "mcp:callerContext": { kind: "member", permission: "org:read" },
  "mcp:findMissingId": { kind: "member", permission: "org:read" },
  "mcp:getCampaign": { kind: "member", permission: "campaigns:manage" },
  "mcp:getCheckout": { kind: "member", permission: "payments:read" },
  "mcp:getDiscountCode": { kind: "member", permission: "discounts:manage" },
  "mcp:getEvent": { kind: "member", permission: "events:read" },
  "mcp:getParticipantField": { kind: "member", permission: "participants:read" },
  "mcp:getRegistration": { kind: "member", permission: "participants:read" },
  "mcp:participantFieldKeysForEvent": { kind: "member", permission: "participants:read" },
  "mcp:participantFieldKeysForRegistration": { kind: "member", permission: "participants:read" },
  "mcp:getWaitlistEntry": { kind: "member", permission: "waitlist:manage" },
  "mcp:isAvailable": { kind: "public" },
  "mcpImages:setEventImage": { kind: "member", permission: "events:manage" },
  "mcpImages:setOrganizationIcon": { kind: "member", permission: "org:manage" },
  "mcpImages:setOrganizationLogo": { kind: "member", permission: "org:manage" },
  "memberships:current": { kind: "public" },
  "memberships:exportPage": { kind: "member", permission: "access:manage" },
  "memberships:grant": { kind: "member", permission: "access:manage" },
  "memberships:listPeople": { kind: "member", permission: "access:manage" },
  "memberships:revoke": { kind: "member", permission: "access:manage" },
  "notifications/manage:create": { kind: "member", permission: "notifications:manage" },
  "notifications/manage:list": { kind: "member", permission: "notifications:manage" },
  "notifications/manage:remove": { kind: "member", permission: "notifications:manage" },
  "notifications/manage:resendEmailVerification": {
    kind: "member",
    permission: "notifications:manage",
  },
  "notifications/manage:sendTest": { kind: "member", permission: "notifications:manage" },
  "notifications/manage:update": { kind: "member", permission: "notifications:manage" },
  "notifications/manage:verifyEmail": { kind: "member", permission: "notifications:manage" },
  "organizations:cleanupBrandingUpload": { kind: "member", permission: "org:manage" },
  "organizations:generateBrandingUploadUrl": { kind: "member", permission: "org:manage" },
  "oauthGrants:consentClient": { kind: "user" },
  "oauthGrants:listMine": { kind: "user" },
  "oauthGrants:revoke": { kind: "user" },
  "organizations:get": { kind: "member", permission: "org:read" },
  "organizations:getPublicPage": { kind: "public" },
  "organizations:getEventFeed": { kind: "public" },
  "organizations:getSitemap": { kind: "public" },
  "organizations:listPublicEvents": { kind: "public" },
  "organizations:registerBrandingStorage": { kind: "member", permission: "org:manage" },
  "organizations:removeIcon": { kind: "member", permission: "org:manage" },
  "organizations:removeLogo": { kind: "member", permission: "org:manage" },
  "organizations:removeOrganizationLink": { kind: "member", permission: "org:manage" },
  "organizations:reorderOrganizationLinks": { kind: "member", permission: "org:manage" },
  "organizations:saveOrganizationLink": { kind: "member", permission: "org:manage" },
  "organizations:setAllowAiAssistants": {
    kind: "member",
    permission: "org:manage",
    sessionOnly: true,
  },
  "organizations:updateBranding": { kind: "member", permission: "org:manage" },
  "organizations:updateCountry": { kind: "member", permission: "org:manage" },
  "organizations:updateSettings": { kind: "member", permission: "org:manage" },
  "organizations:updateTimeZone": { kind: "member", permission: "org:manage" },
  "participantFields:archive": { kind: "member", permission: "participants:manage" },
  "participantFields:create": { kind: "member", permission: "participants:manage" },
  "participantFields:listForEvent": { kind: "member", permission: "participants:read" },
  "participantFields:listForParticipantTable": { kind: "member", permission: "participants:read" },
  "participantFields:listPage": { kind: "member", permission: "participants:read" },
  "participantFields:reorder": { kind: "member", permission: "participants:manage" },
  "participantFields:restore": { kind: "member", permission: "participants:manage" },
  "participantFields:update": { kind: "member", permission: "participants:manage" },
  "payments:exportByIds": { kind: "member", permission: "payments:read" },
  "payments:exportPage": { kind: "member", permission: "payments:read" },
  "payments:listPage": { kind: "member", permission: "payments:read" },
  "payments:revenueForEvent": { kind: "member", permission: "payments:read" },
  "payments:searchPage": { kind: "member", permission: "payments:read" },
  "registrations:badgePage": { kind: "member", permission: "badges:manage" },
  "registrations:badgesByRegistrationIds": { kind: "member", permission: "badges:manage" },
  "registrations:doorListPage": { kind: "member", permission: "participants:read" },
  "registrations:exportByIds": { kind: "member", permission: "participants:read" },
  "registrations:exportPage": { kind: "member", permission: "participants:read" },
  "registrations:importBatch": { kind: "member", permission: "participants:manage" },
  "registrations:importByRegistrationId": { kind: "member", permission: "participants:manage" },
  "registrations:listPage": { kind: "member", permission: "participants:read" },
  "registrations:register": { kind: "verified-submission" },
  "registrations:remove": { kind: "member", permission: "participants:manage" },
  "registrations:removeMany": { kind: "member", permission: "participants:manage" },
  "registrations:resendConfirmation": { kind: "member", permission: "participants:manage" },
  "registrations:resendTicketWithCode": { kind: "verified-submission" },
  "registrations:searchForCheckIn": { kind: "member", permission: "check-in:read" },
  "registrations:searchForEvent": { kind: "member", permission: "participants:read" },
  "registrations:searchPage": { kind: "member", permission: "participants:read" },
  "registrations:update": { kind: "member", permission: "participants:manage" },
  "tickets:checkInByTicketId": { kind: "member", permission: "check-in:perform" },
  "tickets:checkInWithRollingQr": { kind: "member", permission: "check-in:perform" },
  "tickets:getByAccessToken": { kind: "ticket" },
  "tickets:issueRollingQrPayload": { kind: "ticket" },
  "tickets:resendConfirmation": { kind: "ticket" },
  "tickets:undoCheckIn": { kind: "member", permission: "check-in:undo" },
  "users:cleanupAvatarUpload": { kind: "user" },
  "users:current": { kind: "public" },
  "users:ensureCurrent": { kind: "authenticated" },
  "users:generateAvatarUploadUrl": { kind: "user" },
  "users:registerAvatarStorage": { kind: "user" },
  "users:removeAvatar": { kind: "user" },
  "users:setAvatar": { kind: "user" },
  "users:updateProfile": { kind: "user" },
  "verificationCodes:altchaChallenge": { kind: "public" },
  "waitlist:exportByIds": { kind: "member", permission: "waitlist:manage" },
  "waitlist:exportPage": { kind: "member", permission: "waitlist:manage" },
  "waitlist:importBatch": { kind: "member", permission: "waitlist:manage" },
  "waitlist:join": { kind: "verified-submission" },
  "waitlist:listPage": { kind: "member", permission: "waitlist:manage" },
  "waitlist:remove": { kind: "member", permission: "waitlist:manage" },
  "waitlist:removeMany": { kind: "member", permission: "waitlist:manage" },
  "waitlist:searchPage": { kind: "member", permission: "waitlist:manage" },
  "waitlist:update": { kind: "member", permission: "waitlist:manage" },
} as const satisfies Record<string, ManifestEntry>;

const MANIFEST_BY_KEY = new Map<string, ManifestEntry>(Object.entries(PUBLIC_FUNCTION_MANIFEST));

type PublicFunctionMeta = {
  key: string;
  fnKind: "query" | "mutation" | "action";
  argsValidatorJson: string;
};

function isRegisteredPublicFunction(value: RegisteredConvexFn | null | undefined): boolean {
  return value?.isPublic === true;
}

function functionKindOf(fn: RegisteredConvexFn): PublicFunctionMeta["fnKind"] | null {
  if (fn.isQuery) return "query";

  if (fn.isMutation) return "mutation";

  if (fn.isAction) return "action";

  return null;
}

function discoverPublicFunctions(): PublicFunctionMeta[] {
  const discovered: PublicFunctionMeta[] = [];

  for (const [filePath, exportsObj] of Object.entries(publicModules)) {
    const modulePath = filePath.replace(/^\.\//, "").replace(/\.ts$/, "");

    for (const [exportName, exportedValue] of Object.entries(exportsObj)) {
      if (!isRegisteredPublicFunction(exportedValue)) continue;

      const fnKind = functionKindOf(exportedValue);

      if (!fnKind) continue;

      discovered.push({
        key: `${modulePath}:${exportName}`,
        fnKind,
        argsValidatorJson: exportedValue.exportArgs ? exportedValue.exportArgs() : "{}",
      });
    }
  }

  return discovered.toSorted((a, b) => a.key.localeCompare(b.key));
}

type ValidatorNode =
  | { type: "null" }
  | { type: "number" }
  | { type: "bigint" }
  | { type: "boolean" }
  | { type: "string" }
  | { type: "bytes" }
  | { type: "any" }
  | { type: "id"; tableName: string }
  | { type: "literal"; value: string | number | boolean }
  | { type: "array"; value: ValidatorNode }
  | { type: "union"; value: ValidatorNode[] }
  | { type: "record"; keys: ValidatorNode; values: { fieldType: ValidatorNode } }
  | {
      type: "object";
      value: Record<string, { fieldType: ValidatorNode; optional: boolean }>;
    };

const validatorNodeSchema: z.ZodType<ValidatorNode> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("null") }),
    z.object({ type: z.literal("number") }),
    z.object({ type: z.literal("bigint") }),
    z.object({ type: z.literal("boolean") }),
    z.object({ type: z.literal("string") }),
    z.object({ type: z.literal("bytes") }),
    z.object({ type: z.literal("any") }),
    z.object({ type: z.literal("id"), tableName: z.string() }),
    z.object({
      type: z.literal("literal"),
      value: z.union([z.string(), z.number(), z.boolean()]),
    }),
    z.object({ type: z.literal("array"), value: validatorNodeSchema }),
    z.object({ type: z.literal("union"), value: z.array(validatorNodeSchema) }),
    z.object({
      type: z.literal("record"),
      keys: validatorNodeSchema,
      values: z.object({ fieldType: validatorNodeSchema }),
    }),
    z.object({
      type: z.literal("object"),
      value: z.record(
        z.string(),
        z.object({ fieldType: validatorNodeSchema, optional: z.boolean() }),
      ),
    }),
  ]),
);

type SampleArgs = Record<string, Value>;

function sampleObjectArgs(
  node: Extract<ValidatorNode, { type: "object" }>,
  ids: ReadonlyMap<string, string>,
): SampleArgs {
  const entries: [string, Value][] = [];

  for (const [key, field] of Object.entries(node.value)) {
    if (field.optional) continue;

    if (key === "paginationOpts") {
      entries.push([key, { numItems: 10, cursor: null }]);
      continue;
    }

    entries.push([key, sampleValue(field.fieldType, ids)]);
  }

  return Object.fromEntries(entries);
}

function sampleValue(node: ValidatorNode, ids: ReadonlyMap<string, string>): Value {
  switch (node.type) {
    case "null":
      return null;
    case "number":
      return 1;
    case "bigint":
      return 1n;
    case "boolean":
      return false;
    case "string":
      return "test";
    case "bytes":
      return new ArrayBuffer(0);
    case "any":
      return null;
    case "literal":
      return node.value;
    case "id": {
      const id = ids.get(node.tableName);

      if (!id) throw new Error(`Missing fixture ID for table "${node.tableName}"`);

      return id;
    }

    case "array":
      return [];
    case "record":
      return {};
    case "union": {
      const first = node.value[0];

      return first ? sampleValue(first, ids) : null;
    }

    case "object":
      return sampleObjectArgs(node, ids);
  }
}

async function invokeFunction(
  caller: Pick<TestConvexApp, "query" | "mutation" | "action">,
  fn: PublicFunctionMeta,
  args: Record<string, Value>,
): Promise<void> {
  if (fn.fnKind === "query") {
    await caller.query(makeFunctionReference<"query">(fn.key), args);

    return;
  }

  if (fn.fnKind === "mutation") {
    await caller.mutation(makeFunctionReference<"mutation">(fn.key), args);

    return;
  }

  await caller.action(makeFunctionReference<"action">(fn.key), args);
}

function isAccessOrPermissionRejection(message: string): boolean {
  return (
    message.includes("You do not have access to this organisation") ||
    message.includes("You do not have permission to perform this action") ||
    message.includes("Not authenticated") ||
    message.includes(MCP_SESSION_ONLY_MESSAGE)
  );
}

function isMcpSessionOnlyEntry(entry: ManifestEntry): boolean {
  if (entry.kind === "user") return true;

  if (entry.kind === "member") {
    return entry.sessionOnly === true || MCP_SESSION_ONLY_PERMISSIONS.has(entry.permission);
  }

  return false;
}

async function assertPassesAuth(
  caller: Pick<TestConvexApp, "query" | "mutation" | "action">,
  fn: PublicFunctionMeta,
  args: SampleArgs,
): Promise<string | null> {
  try {
    await invokeFunction(caller, fn, args);

    return null;
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);

    return isAccessOrPermissionRejection(message) ? `${fn.key}: ${message}` : null;
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("APP_URL", APP_URL);
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

test("every exported public Convex function is declared in the permissions manifest", () => {
  const discoveredKeys = discoverPublicFunctions().map((fn) => fn.key);
  const manifestKeys = Object.keys(PUBLIC_FUNCTION_MANIFEST).toSorted((a, b) => a.localeCompare(b));

  expect(discoveredKeys).toEqual(manifestKeys);
});

async function setUpManifestFixture() {
  const t = convexTest(schema, convexModules);

  registerBetterAuth(t, authModules);

  const fixture = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const admin = await insertAdmin(ctx, org._id);
    const helper = await insertHelper(ctx, org._id);

    const plainUserId = await ctx.db.insert("users", {
      subject: "manifest-plain-user",
      email: "plain@example.com",
      nameCustomized: false,
      avatarCustomized: false,
      updatedAt: Date.now(),
    });

    const event = await insertEvent(ctx, { orgId: org._id, status: "open" });
    const { registration, ticket } = await insertRegistration(ctx, { event });

    const fieldId = await ctx.db.insert("participantFields", {
      eventId: event._id,
      key: "company",
      label: "Company",
      type: "text",
      filledBy: "participant",
      required: false,
      order: 0,
      optionAnswerCounts: {},
      optionsRevision: 0,
      answerCount: 0,
      updatedAt: Date.now(),
    });

    const discountCodeId = await ctx.db.insert("discountCodes", {
      eventId: event._id,
      code: "TEST10",
      type: "percent",
      value: 10,
      usedCount: 0,
      active: true,
      updatedAt: Date.now(),
    });

    const waitlistEntryId = await ctx.db.insert("waitlistEntries", {
      eventId: event._id,
      name: "Waiter",
      email: "waiter@example.com",
      nameSortKey: "waiter",
      searchText: "waiter waiter@example.com",
      updatedAt: Date.now(),
    });

    const checkoutId = await ctx.db.insert("checkoutSessions", {
      eventId: event._id,
      attendeeName: registration.attendeeName,
      attendeeEmail: registration.attendeeEmail,
      fieldValues: {},
      amountCents: 2_500,
      searchText: "",
      status: "completed",
      detail: {
        kind: "completed",
        registrationId: registration._id,
        completedAt: Date.now(),
        ticketHandoffOpen: false,
      },
      submissionKey: "manifest-checkout",
      stripeExpiresAt: Math.floor(Date.now() / 1_000),
      expiresAt: Date.now(),
      updatedAt: Date.now(),
    });

    const campaignId = await ctx.db.insert("emailCampaigns", {
      eventId: event._id,
      subject: "Hello",
      fields: [],
      status: "sent",
      createdByUserId: admin.user._id,
      recipientCount: 0,
      batchesStarted: 0,
      updatedAt: Date.now(),
    });

    await ctx.db.insert("emailCampaignBodies", {
      campaignId,
      eventId: event._id,
      body: richTextDoc("Body"),
    });

    const notificationId = await ctx.db.insert("notifications", {
      orgId: org._id,
      enabledEvents: [],
      connection: { channel: "email", address: "alerts@example.com" },
      verification: { kind: "none" },
      updatedAt: Date.now(),
    });

    const storageId = await ctx.storage.store(new Blob(["test"], { type: "image/png" }));

    const orgBrandingUploadId = await ctx.db.insert("orgBrandingUploads", {
      orgId: org._id,
      field: "icon",
      updatedAt: Date.now(),
    });

    const eventImageUploadId = await ctx.db.insert("eventImageUploads", {
      orgId: org._id,
      eventId: event._id,
      updatedAt: Date.now(),
    });

    const templateId = await ctx.db.insert("badgeTemplates", {
      eventId: event._id,
      paperSize: "a4",
      badge: { widthMm: 90, heightMm: 55 },
      orgLogoHeightMm: 10,
      sponsorLogoHeightMm: 8,
      showLogo: true,
      showSponsorLogos: false,
      accentEnabled: false,
      accentColorSource: "organization",
      lineGapMm: 2,
      lines: [],
      sponsorLogos: [],
      updatedAt: Date.now(),
    });

    const sponsorUploadId = await ctx.db.insert("badgeSponsorLogoUploads", {
      orgId: org._id,
      eventId: event._id,
      templateId,
      updatedAt: Date.now(),
    });

    const userAvatarUploadId = await ctx.db.insert("userAvatarUploads", {
      userId: admin.user._id,
      updatedAt: Date.now(),
    });

    const auditEntryId = await ctx.db.insert("auditLog", {
      orgId: org._id,
      actorId: admin.user._id,
      actorName: admin.user.email,
      actorRole: "admin",
      action: "Test entry",
      targets: [],
      searchText: "Test entry",
    });

    const operationId = await ctx.db.insert("auditLogOperations", {
      orgId: org._id,
      actorId: admin.user._id,
      actorRole: "admin",
      remainingBatches: 1,
    });

    const idEntries: [string, string][] = [
      ["organizations", org._id],
      ["auditLog", auditEntryId],
      ["auditLogOperations", operationId],
      ["users", plainUserId],
      ["memberships", helper.membership._id],
      ["events", event._id],
      ["registrations", registration._id],
      ["tickets", ticket._id],
      ["checkoutSessions", checkoutId],
      ["participantFields", fieldId],
      ["discountCodes", discountCodeId],
      ["waitlistEntries", waitlistEntryId],
      ["emailCampaigns", campaignId],
      ["notifications", notificationId],
      ["_storage", storageId],
      ["orgBrandingUploads", orgBrandingUploadId],
      ["eventImageUploads", eventImageUploadId],
      ["badgeTemplates", templateId],
      ["badgeSponsorLogoUploads", sponsorUploadId],
      ["userAvatarUploads", userAvatarUploadId],
    ];

    return {
      idEntries,
      adminSubject: admin.user.subject,
      helperSubject: helper.user.subject,
      plainSubject: "manifest-plain-user",
    };
  });

  return { t, ids: new Map<string, string>(fixture.idEntries), ...fixture };
}

test("every member-gated and user-gated public Convex function enforces its manifest policy at runtime", async () => {
  const discovered = discoverPublicFunctions();

  expect(discovered.length).toBeGreaterThan(0);

  const { t, ids, adminSubject, helperSubject, plainSubject } = await setUpManifestFixture();
  const asAdmin = t.withIdentity({ subject: adminSubject });
  const asHelper = t.withIdentity({ subject: helperSubject });
  const asPlainUser = t.withIdentity({ subject: plainSubject });

  const userEntries: { fn: PublicFunctionMeta; args: Record<string, Value> }[] = [];

  const memberEntries: {
    fn: PublicFunctionMeta;
    permission: Permission;
    args: Record<string, Value>;
  }[] = [];

  for (const fn of discovered) {
    const entry = MANIFEST_BY_KEY.get(fn.key);

    if (!entry) throw new Error(`Missing manifest entry for ${fn.key}`);

    if (entry.kind !== "member" && entry.kind !== "user" && entry.kind !== "authenticated") {
      continue;
    }

    const argsNode = validatorNodeSchema.parse(JSON.parse(fn.argsValidatorJson));

    if (argsNode.type !== "object") {
      throw new Error(`Expected object args validator for ${fn.key}`);
    }

    const args = sampleObjectArgs(argsNode, ids);

    if (entry.kind === "member") {
      memberEntries.push({ fn, permission: entry.permission, args });
    } else {
      userEntries.push({ fn, args });
    }
  }

  for (const { fn, args } of userEntries) {
    await expect(invokeFunction(t, fn, args), `${fn.key} unauthenticated`).rejects.toThrow(
      "Not authenticated",
    );
  }

  for (const { fn, args } of memberEntries) {
    await expect(invokeFunction(t, fn, args), `${fn.key} unauthenticated`).rejects.toThrow(
      "You do not have access to this organisation",
    );
    await expect(invokeFunction(asPlainUser, fn, args), `${fn.key} non-member`).rejects.toThrow(
      "You do not have access to this organisation",
    );
  }

  const deniedHelperEntries = memberEntries.filter(
    ({ permission }) => !hasPermission("helper", permission),
  );

  for (const { fn, args } of deniedHelperEntries) {
    await expect(invokeFunction(asHelper, fn, args), `${fn.key} helper denied`).rejects.toThrow(
      "You do not have permission to perform this action",
    );
  }

  const allowedHelperEntries = memberEntries.filter(({ permission }) =>
    hasPermission("helper", permission),
  );

  const helperAuthFailures: string[] = [];

  for (const { fn, args } of allowedHelperEntries) {
    const failure = await assertPassesAuth(asHelper, fn, args);

    if (failure) helperAuthFailures.push(failure);
  }

  expect(helperAuthFailures).toEqual([]);

  const adminAuthFailures: string[] = [];

  for (const { fn, args } of memberEntries.filter((entry) => entry.fn.fnKind !== "action")) {
    const failure = await assertPassesAuth(asAdmin, fn, args);

    if (failure) adminAuthFailures.push(failure);
  }

  expect(adminAuthFailures).toEqual([]);
});

test("every session-only public Convex function refuses an MCP caller", async () => {
  const discovered = discoverPublicFunctions();
  const { t, ids, adminSubject } = await setUpManifestFixture();

  const asMcpManage = t.withIdentity({
    issuer: mcpIssuerUrl(APP_URL),
    subject: adminSubject,
    scope: "read manage",
    client_id: "manifest-mcp-client",
    huia_issued_at: Date.now(),
  });

  const asMcpRead = t.withIdentity({
    issuer: mcpIssuerUrl(APP_URL),
    subject: adminSubject,
    scope: "read",
    client_id: "manifest-mcp-client",
    huia_issued_at: Date.now(),
  });

  const sessionOnlyEntries: { fn: PublicFunctionMeta; args: Record<string, Value> }[] = [];

  for (const fn of discovered) {
    const entry = MANIFEST_BY_KEY.get(fn.key);

    if (!entry) throw new Error(`Missing manifest entry for ${fn.key}`);

    if (!isMcpSessionOnlyEntry(entry)) continue;

    const argsNode = validatorNodeSchema.parse(JSON.parse(fn.argsValidatorJson));

    if (argsNode.type !== "object") {
      throw new Error(`Expected object args validator for ${fn.key}`);
    }

    sessionOnlyEntries.push({ fn, args: sampleObjectArgs(argsNode, ids) });
  }

  const testedKeys = sessionOnlyEntries.map(({ fn }) => fn.key);

  expect(testedKeys).toEqual(
    expect.arrayContaining([
      "allowlist:getSettings",
      "allowlist:regenerateSecret",
      "allowlist:test",
      "allowlist:update",
      "badges:getTemplate",
      "badges:saveTemplate",
      "memberships:exportPage",
      "memberships:grant",
      "memberships:listPeople",
      "memberships:revoke",
      "notifications/manage:create",
      "notifications/manage:list",
      "notifications/manage:sendTest",
      "organizations:setAllowAiAssistants",
      "registrations:badgePage",
      "registrations:badgesByRegistrationIds",
      "users:cleanupAvatarUpload",
      "users:generateAvatarUploadUrl",
      "users:registerAvatarStorage",
      "users:removeAvatar",
      "users:setAvatar",
      "users:updateProfile",
    ]),
  );

  for (const { fn, args } of sessionOnlyEntries) {
    await expect(invokeFunction(asMcpManage, fn, args), `${fn.key} MCP manage`).rejects.toThrow(
      MCP_SESSION_ONLY_MESSAGE,
    );
    await expect(invokeFunction(asMcpRead, fn, args), `${fn.key} MCP read`).rejects.toThrow(
      MCP_SESSION_ONLY_MESSAGE,
    );
  }
});
