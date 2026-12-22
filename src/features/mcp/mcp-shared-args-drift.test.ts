import { zodToConvex } from "convex-helpers/server/zod4";
import { getFunctionName } from "convex/server";
import type { FunctionReference } from "convex/server";
import { Schema, SchemaAST } from "effect";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { memberSchemaMutation } from "@/convex/lib/schemaMutations";
import { buildImageMcpTools } from "@/features/mcp/mcp-image-tools";
import { EMPTY_STRING_CLEARS_MESSAGE } from "@/features/mcp/mcp-write-tool-helpers";
import type { AnyMcpToolDefinition } from "@/features/mcp/mcp-tool-helpers";
import { buildWriteMcpTools } from "@/features/mcp/mcp-write-tools";
import { createCampaignArgs } from "@/shared/campaigns";
import { createCheckInSessionArgs, renameCheckInSessionArgs } from "@/shared/check-in-sessions";
import { createDiscountCodeArgs, updateDiscountCodeArgs } from "@/shared/discount-code-args";
import { createEventArgs, duplicateEventArgs, updateEventArgs } from "@/shared/events";
import { MAX_EVENT_CAPACITY, PLACE_ALTERNATIVES_LIMIT } from "@/shared/limits";
import { updateOrganizationSettingsArgs } from "@/shared/organizations";
import { placeQuerySchema } from "@/shared/place-search";
import {
  createParticipantFieldArgs,
  participantFieldOptionInputSchema,
  updateParticipantFieldArgs,
} from "@/shared/participant-fields";
import { phoneAnswerInputSchema, selectAnswerSchema } from "@/shared/participant-answers";
import { updateRegistrationArgs } from "@/shared/registrations";
import { updateWaitlistEntryArgs } from "@/shared/waitlist";

const jsonValueSchema = z.json();

type JsonValue = z.infer<typeof jsonValueSchema>;

type AllowedDifference =
  | { readonly kind: "id" }
  | { readonly kind: "rich-text"; readonly mcp: z.ZodType }
  | {
      readonly kind: "format-conversion";
      readonly mcp: z.ZodType;
      readonly shared: z.ZodType;
      readonly reason: string;
    }
  | { readonly kind: "mcp-default"; readonly value: JsonValue }
  | { readonly kind: "generated-id" }
  | {
      readonly kind: "items";
      readonly sharedArgsName: string;
      readonly sharedArgs: z.ZodObject;
      readonly allowed: AllowedDifferences;
    }
  | { readonly kind: "not-nullable"; readonly reason: string }
  | { readonly kind: "rejects-empty"; readonly reason: string }
  | { readonly kind: "mcp-only"; readonly mcp: z.ZodType; readonly reason: string }
  | { readonly kind: "mcp-omission"; readonly mcp: z.ZodType; readonly reason: string }
  | { readonly kind: "not-exposed"; readonly reason: string };

type AllowedDifferences = Readonly<
  Record<string, AllowedDifference | readonly AllowedDifference[]>
>;

type ConvexFunction = FunctionReference<"mutation" | "action">;

type EffectArgs = typeof createDiscountCodeArgs | typeof updateDiscountCodeArgs;

type InputFields = Readonly<Record<string, z.core.$ZodType | Schema.Constraint>>;

type SharedArgsEntry = {
  readonly mutation: ConvexFunction;
  readonly sharedArgsName: string;
  readonly sharedArgs: z.ZodObject | EffectArgs;
  readonly onlyFields?: readonly string[];
  readonly allowed: AllowedDifferences;
};

type ExemptEntry = { readonly mutation: ConvexFunction; readonly exempt: "plain-v-args" };

type DriftTableEntry = SharedArgsEntry | ExemptEntry;

const ID: AllowedDifference = { kind: "id" };
const GENERATED_ID: AllowedDifference = { kind: "generated-id" };

const PARTICIPANT_FIELD_OPTION_ITEMS: AllowedDifference = {
  kind: "items",
  sharedArgsName: "participantFieldOptionInputSchema",
  sharedArgs: participantFieldOptionInputSchema,
  allowed: {
    id: GENERATED_ID,
    label: {
      kind: "rejects-empty",
      reason: "Convex drops an option with an empty label, which would remove an existing option",
    },
  },
};

const PLAIN_V_ARGS = "plain-v-args";

const CLEARS_WITH_NULL = "an empty string would clear the stored value; null clears it";
const CLEARS_WITH_CLEAR_FLAG = "set_event_location clears the Location with clear: true";
const GEOCODES_FIRST = "set_event_location geocodes before it calls the mutation";
const UPDATE_EVENT_LOCATION = "update_event leaves the Location to set_event_location";

const EVENT_DAY_STRING: AllowedDifference = {
  kind: "format-conversion",
  mcp: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/u)
    .nullable()
    .optional(),
  shared: z.int().multipleOf(86_400_000).nullable().optional(),
  reason: "update_event converts YYYY-MM-DD to the UTC-midnight epoch ms the shared args require",
};

const EVENT_TIME_STRING: AllowedDifference = {
  kind: "format-conversion",
  mcp: z
    .string()
    .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u)
    .nullable()
    .optional(),
  shared: z.int().min(0).max(1439).nullable().optional(),
  reason: "update_event converts HH:mm to the stored minutes after midnight",
};

const MCP_WRITE_TOOL_SHARED_ARGS = {
  create_event: {
    mutation: api.events.edit.create,
    sharedArgsName: "createEventArgs",
    sharedArgs: createEventArgs,
    allowed: {},
  },
  update_event: {
    mutation: api.events.edit.update,
    sharedArgsName: "updateEventArgs",
    sharedArgs: updateEventArgs,
    allowed: {
      eventId: ID,
      description: {
        kind: "rich-text",
        mcp: z.string().min(1, EMPTY_STRING_CLEARS_MESSAGE).nullable().optional(),
      },
      startDate: EVENT_DAY_STRING,
      endDate: EVENT_DAY_STRING,
      startTime: EVENT_TIME_STRING,
      endTime: EVENT_TIME_STRING,
      contactEmail: { kind: "rejects-empty", reason: CLEARS_WITH_NULL },
      waitlistConfirmationText: { kind: "rejects-empty", reason: CLEARS_WITH_NULL },
      location: { kind: "not-exposed", reason: UPDATE_EVENT_LOCATION },
      latitude: { kind: "not-exposed", reason: UPDATE_EVENT_LOCATION },
      longitude: { kind: "not-exposed", reason: UPDATE_EVENT_LOCATION },
    },
  },
  duplicate_event: {
    mutation: api.events.edit.duplicate,
    sharedArgsName: "duplicateEventArgs",
    sharedArgs: duplicateEventArgs,
    allowed: { eventId: ID },
  },
  set_event_location: {
    mutation: api.events.edit.update,
    sharedArgsName: "updateEventArgs",
    sharedArgs: updateEventArgs,
    onlyFields: ["eventId", "location", "latitude", "longitude"],
    allowed: {
      eventId: ID,
      location: [
        { kind: "rejects-empty", reason: CLEARS_WITH_CLEAR_FLAG },
        { kind: "not-nullable", reason: CLEARS_WITH_CLEAR_FLAG },
      ],
      latitude: { kind: "not-nullable", reason: CLEARS_WITH_CLEAR_FLAG },
      longitude: { kind: "not-nullable", reason: CLEARS_WITH_CLEAR_FLAG },
      query: { kind: "mcp-only", mcp: placeQuerySchema.optional(), reason: GEOCODES_FIRST },
      resultIndex: {
        kind: "mcp-only",
        mcp: z
          .number()
          .int()
          .min(0)
          .max(PLACE_ALTERNATIVES_LIMIT - 1)
          .optional(),
        reason: GEOCODES_FIRST,
      },
      clear: { kind: "mcp-only", mcp: z.boolean().default(false), reason: CLEARS_WITH_CLEAR_FLAG },
    },
  },
  set_event_status: { mutation: api.events.lifecycle.setStatus, exempt: PLAIN_V_ARGS },
  delete_event: { mutation: api.events.lifecycle.remove, exempt: PLAIN_V_ARGS },
  set_event_image: { mutation: api.mcpImages.setEventImage, exempt: PLAIN_V_ARGS },
  remove_event_image: { mutation: api.events.images.removeImage, exempt: PLAIN_V_ARGS },
  create_check_in_session: {
    mutation: api.events.checkInSessions.create,
    sharedArgsName: "createCheckInSessionArgs",
    sharedArgs: createCheckInSessionArgs,
    allowed: { eventId: ID },
  },
  rename_check_in_session: {
    mutation: api.events.checkInSessions.rename,
    sharedArgsName: "renameCheckInSessionArgs",
    sharedArgs: renameCheckInSessionArgs,
    allowed: { eventId: ID },
  },
  reorder_check_in_sessions: {
    mutation: api.events.checkInSessions.reorder,
    exempt: PLAIN_V_ARGS,
  },
  activate_check_in_session: {
    mutation: api.events.checkInSessions.setActive,
    exempt: PLAIN_V_ARGS,
  },
  delete_check_in_session: { mutation: api.events.checkInSessions.remove, exempt: PLAIN_V_ARGS },
  check_in: { mutation: api.tickets.checkInByTicketId, exempt: PLAIN_V_ARGS },
  undo_check_in: { mutation: api.tickets.undoCheckIn, exempt: PLAIN_V_ARGS },
  create_participant_field: {
    mutation: api.participantFields.create,
    sharedArgsName: "createParticipantFieldArgs",
    sharedArgs: createParticipantFieldArgs,
    allowed: {
      eventId: ID,
      required: { kind: "mcp-default", value: false },
      options: PARTICIPANT_FIELD_OPTION_ITEMS,
    },
  },
  update_participant_field: {
    mutation: api.participantFields.update,
    sharedArgsName: "updateParticipantFieldArgs",
    sharedArgs: updateParticipantFieldArgs,
    allowed: {
      fieldId: ID,
      options: PARTICIPANT_FIELD_OPTION_ITEMS,
      order: { kind: "not-exposed", reason: "reorder_participant_fields sets the order" },
    },
  },
  archive_participant_field: { mutation: api.participantFields.archive, exempt: PLAIN_V_ARGS },
  restore_participant_field: { mutation: api.participantFields.restore, exempt: PLAIN_V_ARGS },
  reorder_participant_fields: { mutation: api.participantFields.reorder, exempt: PLAIN_V_ARGS },
  import_registrations: { mutation: api.registrations.importBatch, exempt: PLAIN_V_ARGS },
  update_registration: {
    mutation: api.registrations.update,
    sharedArgsName: "updateRegistrationArgs",
    sharedArgs: updateRegistrationArgs,
    allowed: {
      registrationId: ID,
      answers: {
        kind: "mcp-omission",
        mcp: z
          .record(
            z.string(),
            z.union([
              z.string(),
              z.boolean(),
              z.null(),
              phoneAnswerInputSchema,
              selectAnswerSchema,
            ]),
          )
          .optional(),
        reason: "unmatchedLabel is the dashboard CSV import's fallback for an unknown option label",
      },
      partialAnswers: {
        kind: "not-exposed",
        reason: "update_registration always sends partialAnswers: true",
      },
    },
  },
  delete_registration: { mutation: api.registrations.remove, exempt: PLAIN_V_ARGS },
  resend_confirmation: { mutation: api.registrations.resendConfirmation, exempt: PLAIN_V_ARGS },
  decide_disputed_ticket: {
    mutation: api.checkouts.disputes.decideDisputedTicket,
    exempt: PLAIN_V_ARGS,
  },
  import_waitlist: { mutation: api.waitlist.importBatch, exempt: PLAIN_V_ARGS },
  update_waitlist_entry: {
    mutation: api.waitlist.update,
    sharedArgsName: "updateWaitlistEntryArgs",
    sharedArgs: updateWaitlistEntryArgs,
    allowed: { entryId: ID },
  },
  delete_waitlist_entry: { mutation: api.waitlist.remove, exempt: PLAIN_V_ARGS },
  create_discount_code: {
    mutation: api.discountCodes.create,
    sharedArgsName: "createDiscountCodeArgs",
    sharedArgs: createDiscountCodeArgs,
    allowed: {
      eventId: ID,
      value: { kind: "mcp-default", value: 0 },
      active: { kind: "mcp-default", value: true },
    },
  },
  update_discount_code: {
    mutation: api.discountCodes.update,
    sharedArgsName: "updateDiscountCodeArgs",
    sharedArgs: updateDiscountCodeArgs,
    allowed: { discountCodeId: ID },
  },
  set_discount_code_active: { mutation: api.discountCodes.toggleActive, exempt: PLAIN_V_ARGS },
  delete_discount_code: { mutation: api.discountCodes.remove, exempt: PLAIN_V_ARGS },
  send_campaign: {
    mutation: api.communications.campaigns.createAndSend,
    sharedArgsName: "createCampaignArgs",
    sharedArgs: createCampaignArgs,
    allowed: { eventId: ID, body: { kind: "rich-text", mcp: z.string().min(1) } },
  },
  cancel_scheduled_campaign: {
    mutation: api.communications.campaigns.cancelScheduled,
    exempt: PLAIN_V_ARGS,
  },
  update_organization: {
    mutation: api.organizations.updateSettings,
    sharedArgsName: "updateOrganizationSettingsArgs",
    sharedArgs: updateOrganizationSettingsArgs,
    allowed: {
      publicDescription: {
        kind: "rich-text",
        mcp: z.string().min(1, EMPTY_STRING_CLEARS_MESSAGE).nullable().optional(),
      },
      termsUrl: { kind: "rejects-empty", reason: CLEARS_WITH_NULL },
      privacyUrl: { kind: "rejects-empty", reason: CLEARS_WITH_NULL },
      refundPolicyUrl: { kind: "rejects-empty", reason: CLEARS_WITH_NULL },
    },
  },
  set_organization_icon: { mutation: api.mcpImages.setOrganizationIcon, exempt: PLAIN_V_ARGS },
  remove_organization_icon: { mutation: api.organizations.removeIcon, exempt: PLAIN_V_ARGS },
  set_organization_logo: { mutation: api.mcpImages.setOrganizationLogo, exempt: PLAIN_V_ARGS },
  remove_organization_logo: { mutation: api.organizations.removeLogo, exempt: PLAIN_V_ARGS },
} satisfies Record<string, DriftTableEntry>;

const MCP_WRITE_TOOL_SHARED_ARGS_BY_TOOL = new Map<string, DriftTableEntry>(
  Object.entries(MCP_WRITE_TOOL_SHARED_ARGS),
);

const DERIVATION_KINDS = new Set<string>(["mcp-default", "not-nullable", "rejects-empty"]);

const propertyJsonSchemaSchema = z.looseObject({
  type: jsonValueSchema.optional(),
  anyOf: z.array(z.looseObject({ type: jsonValueSchema.optional() })).optional(),
  items: jsonValueSchema.optional(),
  default: jsonValueSchema.optional(),
});

type PropertyJsonSchema = z.infer<typeof propertyJsonSchemaSchema>;

const objectJsonSchema = z.looseObject({
  properties: z.record(z.string(), propertyJsonSchemaSchema).default({}),
  required: z.array(z.string()).default([]),
});

type ObjectJsonSchema = z.infer<typeof objectJsonSchema>;

const jsonObjectSchema = z.record(z.string(), jsonValueSchema.optional());

const convexObjectValidatorSchema = z.object({
  type: z.literal("object"),
  value: z.record(z.string(), z.object({ fieldType: jsonValueSchema, optional: z.boolean() })),
});

const convexValidatorSchema = z.object({ json: convexObjectValidatorSchema });

type RegisteredConvexFunction = { readonly exportArgs?: () => string };

const effectFieldsSchema = z.record(z.string(), z.custom<Schema.Constraint>(Schema.isSchema));

const registeredFunctionSchema = z.object({ exportArgs: z.function({ output: z.string() }) });

const convexModules = import.meta.glob<Record<string, RegisteredConvexFunction>>([
  "/convex/**/*.ts",
  "!/convex/**/*.test.ts",
  "!/convex/_generated/**",
  "!/convex/betterAuth/**",
]);

const ZID_JSON_SCHEMA = {};

const MCP_ID_JSON_SCHEMA = { type: "string" };

const descriptionTextSchema = z.string();

function canonical(value: JsonValue | PropertyJsonSchema | undefined) {
  if (value === undefined) return "undefined";

  return JSON.stringify(value, (key, entry: JsonValue) => {
    if (key === "description" && descriptionTextSchema.safeParse(entry).success) return undefined;

    const object = Array.isArray(entry) ? null : jsonObjectSchema.safeParse(entry);

    return object?.success
      ? Object.fromEntries(Object.entries(object.data).toSorted(([a], [b]) => a.localeCompare(b)))
      : entry;
  });
}

function toJsonSchema(schema: z.ZodType) {
  return z.toJSONSchema(schema, { io: "input", target: "draft-2020-12", unrepresentable: "any" });
}

function sharedArgsJsonSchema(sharedArgs: SharedArgsEntry["sharedArgs"]) {
  return sharedArgs instanceof z.ZodObject
    ? toJsonSchema(sharedArgs)
    : Schema.toStandardJSONSchemaV1(sharedArgs)["~standard"].jsonSchema.input({
        target: "draft-2020-12",
      });
}

function sharedArgsFields(sharedArgs: SharedArgsEntry["sharedArgs"]): InputFields {
  return sharedArgs instanceof z.ZodObject ? sharedArgs.shape : sharedArgs.fields;
}

function expectedFieldJsonSchema(schema: z.ZodType) {
  const object = objectJsonSchema.parse(toJsonSchema(z.object({ field: schema })));

  return { schema: object.properties.field, required: object.required.includes("field") };
}

function withoutNull(schema: PropertyJsonSchema): PropertyJsonSchema | null {
  const { type, anyOf, ...rest } = schema;

  if (Array.isArray(type) && type.includes("null")) {
    const remaining = type.filter((entry) => entry !== "null");

    return { ...rest, type: remaining.length === 1 ? remaining[0] : remaining };
  }

  const nonNull = anyOf?.filter((entry) => entry.type !== "null") ?? [];

  if (anyOf?.length === 2 && nonNull.length === 1 && nonNull[0]) {
    return { ...rest, ...nonNull[0] };
  }

  return null;
}

function withMinLength(entry: NonNullable<PropertyJsonSchema["anyOf"]>[number]) {
  return entry.type === "string" ? { ...entry, minLength: 1 } : entry;
}

function rejectingEmpty(schema: PropertyJsonSchema): PropertyJsonSchema | null {
  const { type, anyOf, ...rest } = schema;

  if (type === "string") return { ...schema, minLength: 1 };

  if (
    Array.isArray(type) &&
    type.length === 2 &&
    type.includes("string") &&
    type.includes("null")
  ) {
    return { ...rest, anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] };
  }

  if (anyOf?.some((entry) => entry.type === "string")) {
    return { ...rest, anyOf: anyOf.map((entry) => withMinLength(entry)) };
  }

  return null;
}

function listedDifferences(entry: SharedArgsEntry, field: string): readonly AllowedDifference[] {
  const listed = entry.allowed[field];

  if (listed === undefined) return [];

  return "kind" in listed ? [listed] : listed;
}

type FieldComparison = {
  readonly tool: string;
  readonly field: string;
  readonly sharedArgsName: string;
  readonly mcp: PropertyJsonSchema | undefined;
  readonly mcpRequired: boolean;
  readonly shared: PropertyJsonSchema | undefined;
  readonly sharedRequired: boolean;
};

function fieldName({ tool, field }: FieldComparison) {
  return `${tool}.${field}`;
}

function unlistedDifference(comparison: FieldComparison): string | null {
  const { mcp, shared, sharedArgsName, field } = comparison;
  const name = fieldName(comparison);
  const fix = `Use ${sharedArgsName}.shape.${field}, or list the difference in MCP_WRITE_TOOL_SHARED_ARGS with its kind.`;

  if (mcp === undefined) {
    return `${name} is in ${sharedArgsName} but the MCP tool doesn't take it. Expose it, or list it as not-exposed with a reason.`;
  }

  if (shared === undefined) {
    return `${name} is an MCP input that isn't in ${sharedArgsName}. Add it to the shared args, or list it as mcp-only with its schema and a reason.`;
  }

  if (canonical(mcp) !== canonical(shared)) {
    return `${name} drifted from ${sharedArgsName}: MCP ${canonical(mcp)} but shared ${canonical(shared)}. ${fix}`;
  }

  if (comparison.mcpRequired !== comparison.sharedRequired) {
    return `${name} drifted from ${sharedArgsName}: MCP required=${comparison.mcpRequired} but shared required=${comparison.sharedRequired}. ${fix}`;
  }

  return null;
}

function exactMcpSchema(comparison: FieldComparison, expected: z.ZodType, kind: string) {
  const { schema, required } = expectedFieldJsonSchema(expected);
  const name = fieldName(comparison);

  const replacesSharedField = kind === "mcp-omission" || kind === "format-conversion";

  if (replacesSharedField && comparison.shared === undefined) {
    return `${name} is listed as ${kind} but ${comparison.sharedArgsName} doesn't have it. List it as mcp-only instead.`;
  }

  if (!replacesSharedField && comparison.shared !== undefined) {
    return `${name} is listed as ${kind} but ${comparison.sharedArgsName} has it. Remove the entry and use ${comparison.sharedArgsName}.shape.${comparison.field}.`;
  }

  if (canonical(comparison.mcp) !== canonical(schema) || comparison.mcpRequired !== required) {
    return `${name} is listed as ${kind} with ${canonical(schema)} (required=${required}) but the MCP tool has ${canonical(comparison.mcp)} (required=${comparison.mcpRequired}). Update the tool or the listed schema.`;
  }

  return null;
}

function listedDifference(
  comparison: FieldComparison,
  differences: readonly AllowedDifference[],
): string | null {
  const name = fieldName(comparison);
  let { mcp, shared, sharedRequired } = comparison;

  for (const allowed of differences) {
    const stale = `${name} is listed as ${allowed.kind} but`;

    switch (allowed.kind) {
      case "id":
        return canonical(mcp) === canonical(MCP_ID_JSON_SCHEMA) &&
          canonical(shared) === canonical(ZID_JSON_SCHEMA) &&
          comparison.mcpRequired === sharedRequired
          ? null
          : `${stale} MCP ${canonical(mcp)} (required=${comparison.mcpRequired}) isn't a string matching a zid in ${comparison.sharedArgsName}.`;

      case "format-conversion": {
        const expected = expectedFieldJsonSchema(allowed.shared);

        if (
          canonical(shared) !== canonical(expected.schema) ||
          sharedRequired !== expected.required
        ) {
          return `${stale} ${comparison.sharedArgsName} has ${canonical(shared)} (required=${sharedRequired}), not the listed ${canonical(expected.schema)} (required=${expected.required}). Update the conversion and the listed shared schema together.`;
        }

        return exactMcpSchema(comparison, allowed.mcp, allowed.kind);
      }

      case "rich-text":
      case "mcp-only":
      case "mcp-omission":
        return exactMcpSchema(comparison, allowed.mcp, allowed.kind);

      case "not-exposed":
        return mcp === undefined && shared !== undefined
          ? null
          : `${stale} the MCP tool takes it or ${comparison.sharedArgsName} doesn't have it. Remove the entry.`;

      case "generated-id":
        if (mcp === undefined || shared === undefined) {
          return `${stale} it isn't in both the MCP tool and ${comparison.sharedArgsName}.`;
        }

        if (comparison.mcpRequired) return `${stale} the MCP field is required. Make it optional.`;

        sharedRequired = false;
        break;

      case "items":
        return `${stale} items are compared field by field in driftProblems.`;

      case "mcp-default": {
        if (mcp === undefined || canonical(mcp.default) !== canonical(allowed.value)) {
          return `${stale} the MCP default is ${canonical(mcp?.default)}, not ${canonical(allowed.value)}. Update the tool or the listed value.`;
        }

        if (comparison.mcpRequired) return `${stale} the MCP field is still required.`;

        const { default: _default, ...withoutDefault } = mcp;

        mcp = withoutDefault;
        sharedRequired = false;
        break;
      }

      case "not-nullable": {
        const next = shared === undefined ? null : withoutNull(shared);

        if (next === null) return `${stale} ${comparison.sharedArgsName} doesn't accept null.`;

        shared = next;
        break;
      }

      case "rejects-empty": {
        const next = shared === undefined ? null : rejectingEmpty(shared);

        if (next === null) return `${stale} ${comparison.sharedArgsName} doesn't take a string.`;

        shared = next;
        break;
      }
    }
  }

  return unlistedDifference({ ...comparison, mcp, shared, sharedRequired });
}

function hasExtraChecks(schema: z.core.$ZodType): boolean {
  return (schema._zod.def.checks?.length ?? 0) > 0;
}

function isMinOneCheck(check: z.core.$ZodCheck | undefined): boolean {
  const def = check?._zod.def;

  return def?.check === "min_length" && "minimum" in def && def.minimum === 1;
}

function isNonEmptyStringGuard(schema: z.core.$ZodType): boolean {
  if (!(schema instanceof z.ZodString)) return false;

  const checks = schema.def.checks ?? [];

  return (
    checks.some((check) => isMinOneCheck(check)) &&
    checks.every((check) => check._zod.def.check === "overwrite" || isMinOneCheck(check))
  );
}

function matchesSharedField(
  mcpField: z.core.$ZodType,
  sharedField: z.core.$ZodType,
  derivations: ReadonlySet<string>,
): boolean {
  let mcp = mcpField;
  let shared = sharedField;

  if (derivations.has("mcp-default")) {
    if (!(mcp instanceof z.ZodDefault) || hasExtraChecks(mcp)) return false;

    mcp = mcp.unwrap();
  }

  if (derivations.has("not-nullable") || derivations.has("rejects-empty")) {
    if (mcp instanceof z.ZodOptional && shared instanceof z.ZodOptional) {
      if (hasExtraChecks(mcp)) return false;

      mcp = mcp.unwrap();
      shared = shared.unwrap();
    }

    if (derivations.has("not-nullable")) {
      if (!(shared instanceof z.ZodNullable)) return false;

      shared = shared.unwrap();
    } else if (mcp instanceof z.ZodNullable && shared instanceof z.ZodNullable) {
      if (hasExtraChecks(mcp)) return false;

      mcp = mcp.unwrap();
      shared = shared.unwrap();
    }
  }

  if (!derivations.has("rejects-empty")) {
    return mcp._zod.def === shared._zod.def;
  }

  if (mcp instanceof z.ZodString && shared instanceof z.ZodString) {
    const sharedChecks = shared.def.checks ?? [];
    const mcpChecks = mcp.def.checks ?? [];

    return (
      mcp.format === shared.format &&
      mcpChecks.length === sharedChecks.length + 1 &&
      sharedChecks.every((check, index) => mcpChecks[index] === check) &&
      isMinOneCheck(mcpChecks[sharedChecks.length])
    );
  }

  if (mcp instanceof z.ZodPipe && !hasExtraChecks(mcp)) {
    return mcp.def.out._zod.def === shared._zod.def && isNonEmptyStringGuard(mcp.def.in);
  }

  return false;
}

function effectCheckRules(check: SchemaAST.Check<never>): readonly unknown[] {
  return "checks" in check ? check.checks.flatMap(effectCheckRules) : [check.run];
}

function effectSchemaRules(ast: SchemaAST.AST): readonly unknown[] {
  const rules: unknown[] = [ast._tag, SchemaAST.isOptional(ast)];

  rules.push(...(ast.checks ?? []).flatMap(effectCheckRules));

  if (SchemaAST.isLiteral(ast)) rules.push(ast.literal);

  if (SchemaAST.isUnion(ast)) rules.push(...ast.types.flatMap(effectSchemaRules));

  for (const link of ast.encoding ?? []) {
    rules.push(link.transformation.decode, ...effectSchemaRules(link.to));
  }

  return rules;
}

function matchesSharedEffectField(
  mcpField: Schema.Constraint,
  sharedField: Schema.Constraint,
  derivations: ReadonlySet<string>,
): boolean {
  if (derivations.has("not-nullable") || derivations.has("rejects-empty")) return false;

  let mcp = mcpField;

  if (derivations.has("mcp-default")) {
    if (!("to" in mcp) || !Schema.isSchema(mcp.to)) return false;

    mcp = mcp.to;
  }

  const mcpRules = effectSchemaRules(mcp.ast);
  const sharedRules = effectSchemaRules(sharedField.ast);

  return (
    mcpRules.length === sharedRules.length &&
    mcpRules.every((rule, index) => rule === sharedRules[index])
  );
}

function isDerivedFromSharedField(
  mcpField: InputFields[string],
  sharedField: InputFields[string] | undefined,
  derivations: ReadonlySet<string>,
): boolean {
  if (sharedField instanceof z.ZodType && mcpField instanceof z.ZodType) {
    return matchesSharedField(mcpField, sharedField, derivations);
  }

  return (
    Schema.isSchema(sharedField) &&
    Schema.isSchema(mcpField) &&
    matchesSharedEffectField(mcpField, sharedField, derivations)
  );
}

function provenanceProblem(
  tool: string,
  field: string,
  fieldSchema: InputFields[string] | undefined,
  entry: SharedArgsEntry,
  differences: readonly AllowedDifference[],
): string | null {
  if (fieldSchema === undefined) return null;

  if (differences.some((difference) => !DERIVATION_KINDS.has(difference.kind))) return null;

  const expected = differences.map((difference) => difference.kind);

  const sharedField = sharedArgsFields(entry.sharedArgs)[field];

  if (isDerivedFromSharedField(fieldSchema, sharedField, new Set(expected))) {
    return null;
  }

  const steps = expected.length > 0 ? ` with ${expected.join(" then ")}` : "";

  return `${tool}.${field} isn't derived from ${entry.sharedArgsName}.shape.${field}${steps}. Use ${entry.sharedArgsName}.shape.${field} directly instead of a hand-written or extra-wrapped schema.`;
}

function arrayItem(field: InputFields[string] | undefined) {
  if (!(field instanceof z.ZodType)) return null;

  let current: z.core.$ZodType = field;

  if (current instanceof z.ZodOptional) {
    if (hasExtraChecks(current)) return null;

    current = current.unwrap();
  }

  if (
    !(current instanceof z.ZodArray) ||
    hasExtraChecks(current) ||
    !(current.element instanceof z.ZodObject) ||
    hasExtraChecks(current.element)
  ) {
    return null;
  }

  return current.element;
}

function withoutItems(schema: PropertyJsonSchema | undefined) {
  if (schema === undefined) return undefined;

  const { items: _items, ...rest } = schema;

  return rest;
}

function itemProblems(
  comparison: FieldComparison,
  mcpField: InputFields[string] | undefined,
  items: Extract<AllowedDifference, { kind: "items" }>,
  entry: SharedArgsEntry,
): string[] {
  const name = `${fieldName(comparison)}[]`;
  const { mcp, shared } = comparison;

  if (mcp === undefined || shared === undefined) {
    return [
      `${name} is listed as items but isn't in both the MCP tool and ${comparison.sharedArgsName}.`,
    ];
  }

  const arrayProblem = unlistedDifference({
    ...comparison,
    mcp: withoutItems(mcp),
    shared: withoutItems(shared),
  });

  if (arrayProblem) return [arrayProblem];

  const { $schema: _schema, ...itemSchema } = toJsonSchema(items.sharedArgs);

  if (
    canonical(propertyJsonSchemaSchema.parse(itemSchema)) !==
    canonical(propertyJsonSchemaSchema.parse(shared.items))
  ) {
    return [
      `${name} items in ${comparison.sharedArgsName} aren't ${items.sharedArgsName}. List the item schema the shared args use.`,
    ];
  }

  const item = arrayItem(mcpField);

  if (item === null) {
    return [`${name} must be a plain z.array(z.object(...)) without extra refinements.`];
  }

  return driftProblems(name, objectJsonSchema.parse(mcp.items), item.shape, {
    mutation: entry.mutation,
    sharedArgsName: items.sharedArgsName,
    sharedArgs: items.sharedArgs,
    allowed: items.allowed,
  });
}

function driftProblems(
  tool: string,
  mcp: ObjectJsonSchema,
  mcpFields: InputFields,
  entry: SharedArgsEntry,
): string[] {
  const shared = objectJsonSchema.parse(sharedArgsJsonSchema(entry.sharedArgs));

  const sharedFields = Object.keys(shared.properties).filter(
    (field) => entry.onlyFields === undefined || entry.onlyFields.includes(field),
  );

  const fields = new Set([...Object.keys(mcp.properties), ...sharedFields]);
  const problems: string[] = [];

  for (const field of Object.keys(entry.allowed)) {
    if (!fields.has(field) && !(field in shared.properties)) {
      problems.push(
        `${tool}.${field} is listed in MCP_WRITE_TOOL_SHARED_ARGS but neither the MCP tool nor ${entry.sharedArgsName} has it. Remove the entry.`,
      );
    }
  }

  for (const field of fields) {
    const differences = listedDifferences(entry, field);

    const comparison: FieldComparison = {
      tool,
      field,
      sharedArgsName: entry.sharedArgsName,
      mcp: mcp.properties[field],
      mcpRequired: mcp.required.includes(field),
      shared: sharedFields.includes(field) ? shared.properties[field] : undefined,
      sharedRequired: shared.required.includes(field),
    };

    const items = differences.find((difference) => difference.kind === "items");

    if (items?.kind === "items") {
      problems.push(...itemProblems(comparison, mcpFields[field], items, entry));
      continue;
    }

    const problem =
      differences.length > 0
        ? listedDifference(comparison, differences)
        : unlistedDifference(comparison);

    if (problem) problems.push(problem);

    const provenance = provenanceProblem(tool, field, mcpFields[field], entry, differences);

    if (provenance) problems.push(provenance);
  }

  return problems;
}

async function exportedArgs(fn: ConvexFunction) {
  const name = getFunctionName(fn);
  const [modulePath, exportName = "default"] = name.split(":");
  const load = convexModules[`/convex/${modulePath}.ts`];

  if (!load) throw new Error(`No Convex module for ${name}`);

  const exportArgs = (await load())[exportName]?.exportArgs;

  if (!exportArgs) throw new Error(`${name} isn't a registered Convex function`);

  return { name, args: convexObjectValidatorSchema.parse(JSON.parse(exportArgs())) };
}

function sharedArgsValidator(sharedArgs: SharedArgsEntry["sharedArgs"]) {
  if (sharedArgs instanceof z.ZodObject) {
    return convexValidatorSchema.parse(zodToConvex(sharedArgs)).json.value;
  }

  const { exportArgs } = registeredFunctionSchema.parse({
    ...memberSchemaMutation({
      permission: "discounts:manage",
      audit: false,
      args: sharedArgs,
      handler: () => null,
    }),
  });

  return convexObjectValidatorSchema.parse(JSON.parse(exportArgs())).value;
}

async function mutationArgsProblems(tool: string, entry: SharedArgsEntry) {
  const { name, args } = await exportedArgs(entry.mutation);
  const shared = sharedArgsValidator(entry.sharedArgs);
  const problems: string[] = [];
  const fix = `Point ${tool} at the mutation it calls, and the entry at the shared args that mutation validates with.`;

  for (const [field, validator] of Object.entries(shared)) {
    if (canonical(args.value[field]) !== canonical(validator)) {
      problems.push(
        `${tool}: ${name} doesn't validate ${field} with ${entry.sharedArgsName}.shape.${field}. ${fix}`,
      );
    }
  }

  for (const field of Object.keys(args.value)) {
    if (field in shared) continue;

    if (entry.onlyFields !== undefined && !entry.onlyFields.includes(field)) continue;

    if (!listedDifferences(entry, field).some((difference) => difference.kind === "rich-text")) {
      problems.push(
        `${tool}: ${name} takes ${field}, which isn't in ${entry.sharedArgsName}. Move it into the shared args, or list it as rich-text if the MCP tool converts plain text. ${fix}`,
      );
    }
  }

  return problems;
}

function toolInputFields({ inputSchema }: AnyMcpToolDefinition): InputFields | null {
  if (inputSchema instanceof z.ZodObject) return inputSchema.shape;

  if (!Schema.isSchema(inputSchema) || !("fields" in inputSchema)) return null;

  return effectFieldsSchema.parse(inputSchema.fields);
}

function mcpWriteTools(): AnyMcpToolDefinition[] {
  return [...buildWriteMcpTools(), ...buildImageMcpTools()].filter(
    (tool) => !tool.annotations.readOnlyHint,
  );
}

describe("MCP drift guard", () => {
  it("builds every MCP write tool's inputs from the shared args of the mutation it calls", async () => {
    const tools = mcpWriteTools();
    const problems: string[] = [];
    const toolNames = new Set(tools.map((tool) => tool.name));

    for (const name of MCP_WRITE_TOOL_SHARED_ARGS_BY_TOOL.keys()) {
      if (!toolNames.has(name)) {
        problems.push(
          `${name} is in MCP_WRITE_TOOL_SHARED_ARGS but isn't an MCP write tool. Remove the entry.`,
        );
      }
    }

    for (const tool of tools) {
      const entry = MCP_WRITE_TOOL_SHARED_ARGS_BY_TOOL.get(tool.name);

      if (!entry) {
        problems.push(
          `${tool.name} isn't in MCP_WRITE_TOOL_SHARED_ARGS. Add it with the mutation it calls and that mutation's shared args, or as exempt: "plain-v-args" if the mutation has only v.* args.`,
        );
        continue;
      }

      if ("exempt" in entry) {
        await exportedArgs(entry.mutation);
        continue;
      }

      const fields = toolInputFields(tool);

      if (fields === null) {
        problems.push(`${tool.name} must take a z.object() or Schema.Struct() input schema.`);
        continue;
      }

      const inputJson = objectJsonSchema.parse(
        tool.inputSchema["~standard"].jsonSchema.input({ target: "draft-2020-12" }),
      );

      problems.push(
        ...driftProblems(tool.name, inputJson, fields, entry),
        ...(await mutationArgsProblems(tool.name, entry)),
      );
    }

    expect(problems).toEqual([]);
  });

  it("reports an unlisted difference with the tool, the field and how to fix it", () => {
    const capacity = z.number().int().min(0).optional();

    const problems = driftProblems(
      "update_event",
      objectJsonSchema.parse(toJsonSchema(z.object({ eventId: z.string(), capacity }))),
      { capacity },
      {
        mutation: api.events.edit.update,
        sharedArgsName: "updateEventArgs",
        sharedArgs: updateEventArgs.pick({ eventId: true, capacity: true }),
        allowed: { eventId: ID },
      },
    );

    expect(problems).toEqual([
      `update_event.capacity drifted from updateEventArgs: MCP {"maximum":9007199254740991,"minimum":0,"type":"integer"} but shared {"maximum":${MAX_EVENT_CAPACITY},"minimum":0,"type":"integer"}. Use updateEventArgs.shape.capacity, or list the difference in MCP_WRITE_TOOL_SHARED_ARGS with its kind.`,
      `update_event.capacity isn't derived from updateEventArgs.shape.capacity. Use updateEventArgs.shape.capacity directly instead of a hand-written or extra-wrapped schema.`,
    ]);
  });

  it("reports an Effect Schema input that isn't derived from the shared args", () => {
    const { fields } = updateDiscountCodeArgs;
    const sameLimits = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

    const entry: SharedArgsEntry = {
      mutation: api.discountCodes.update,
      sharedArgsName: "updateDiscountCodeArgs",
      sharedArgs: updateDiscountCodeArgs,
      onlyFields: ["code", "value"],
      allowed: {},
    };

    const problemsFor = (input: Pick<typeof fields, "code"> & Schema.Struct.Fields) =>
      driftProblems(
        "update_discount_code",
        objectJsonSchema.parse(
          Schema.toStandardJSONSchemaV1(Schema.Struct(input))["~standard"].jsonSchema.input({
            target: "draft-2020-12",
          }),
        ),
        input,
        entry,
      );

    expect(
      problemsFor({ code: fields.code, value: fields.value.annotate({ description: "Cents." }) }),
    ).toEqual([]);

    expect(problemsFor({ code: fields.code, value: Schema.optionalKey(sameLimits) })).toEqual([
      "update_discount_code.value isn't derived from updateDiscountCodeArgs.shape.value. Use updateDiscountCodeArgs.shape.value directly instead of a hand-written or extra-wrapped schema.",
    ]);

    expect(problemsFor({ code: fields.code, value: fields.maxUses })[0]).toContain(
      "update_discount_code.value drifted from updateDiscountCodeArgs",
    );
  });

  it("reports a table entry that points at a mutation validating different args", async () => {
    expect(
      await mutationArgsProblems("update_waitlist_entry", {
        mutation: api.registrations.update,
        sharedArgsName: "updateWaitlistEntryArgs",
        sharedArgs: updateWaitlistEntryArgs,
        allowed: {},
      }),
    ).toContain(
      "update_waitlist_entry: registrations:update doesn't validate entryId with updateWaitlistEntryArgs.shape.entryId. Point update_waitlist_entry at the mutation it calls, and the entry at the shared args that mutation validates with.",
    );
  });
});
