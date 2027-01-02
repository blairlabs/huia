import { ConvexError, v } from "convex/values";
import * as Result from "effect/Result";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { normalizeBadgeConfig, saveTemplateArgsSchema } from "@/shared/badge-config";
import {
  EDITED_MEANWHILE_PAGE_MESSAGE,
  refuseIfEditedMeanwhile,
} from "@/convex/lib/editedMeanwhile";
import type { MemberContext } from "@/convex/lib/auth";
import { getEventWithMembership, requireEventWithMembership } from "@/convex/lib/events";
import { memberMutation, memberQuery, zMemberMutation } from "@/convex/lib/functions";
import { imageStorageRejectionMessage, validateImageStorage } from "@/convex/lib/images";
import { listParticipantFields } from "@/convex/lib/participantFields";
import { ticketForRegistration } from "@/convex/lib/registrations";
import { LIST_LIMIT, SPONSOR_LOGO_MAX_BYTES } from "@/shared/limits";
import { pendingUploadExpiresAt } from "@/convex/uploads";
import { isStorageInUse } from "@/convex/lib/storageReferences";
import { isReorderOf } from "@/convex/lib/reorder";
import {
  extractTemplateVariableKeys,
  formatAnswer,
  isReservedVariableKey,
} from "@/shared/template-variables";

const MAX_SPONSOR_LOGOS = 10;

type SponsorLogoInput = Doc<"badgeTemplates">["sponsorLogos"][number];

function normalizeSponsorLogos(logos: SponsorLogoInput[]) {
  if (logos.length > MAX_SPONSOR_LOGOS) {
    throw new ConvexError(`You can add at most ${MAX_SPONSOR_LOGOS} sponsor logos`);
  }

  const seenIds = new Set<Id<"_storage">>();

  return logos
    .map((logo) => {
      if (seenIds.has(logo.storageId)) throw new ConvexError("Sponsor logos must be unique");
      seenIds.add(logo.storageId);

      if (!Number.isFinite(logo.order))
        throw new ConvexError("Sponsor logo order must be a number");

      return {
        storageId: logo.storageId,
        order: Math.round(logo.order),
      };
    })
    .toSorted((a, b) => a.order - b.order)
    .map((logo, index) => Object.assign(logo, { order: index }));
}

async function getTemplateForEvent(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<Doc<"badgeTemplates"> | null> {
  return await ctx.db
    .query("badgeTemplates")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .unique();
}

async function loadTemplateWithSponsorUrls(ctx: QueryCtx, eventId: Id<"events">) {
  const template = await getTemplateForEvent(ctx, eventId);

  if (!template) return null;

  const sponsorLogos = (
    await Promise.all(
      template.sponsorLogos.map(async (logo) => {
        const url = await ctx.storage.getUrl(logo.storageId);

        return url ? { ...logo, url } : null;
      }),
    )
  ).filter((logo) => logo !== null);

  return { ...template, sponsorLogos };
}

/** Load an Event's Badge Template with resolved Sponsor logo URLs, or `null` if the Event is inaccessible or has no template. */
export const getTemplate = memberQuery({
  permission: "badges:manage",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);

    if (!event) return null;

    return await loadTemplateWithSponsorUrls(ctx, eventId);
  },
});

/** Load the Event's Badge Template and Participant details needed to reprint a Badge for an unrestricted Ticket at Check-in. */
export const getBadgeForCheckIn = memberQuery({
  permission: "badges:reprint",
  args: { eventId: v.id("events"), registrationId: v.id("registrations") },
  handler: async (ctx, { eventId, registrationId }) => {
    await requireEventWithMembership(ctx, eventId);
    const registration = await ctx.db.get("registrations", registrationId);

    if (!registration || registration.eventId !== eventId) {
      throw new ConvexError("Registration not found");
    }

    const ticket = await ticketForRegistration(ctx, registration._id);

    if (!ticket || ticket.restriction) {
      throw new ConvexError("Badge cannot be printed for this ticket");
    }

    const template = await loadTemplateWithSponsorUrls(ctx, eventId);

    const referencedKeys = template
      ? extractTemplateVariableKeys(template.lines.map((line) => line.template))
      : new Set<string>();

    const answersByKey: Record<string, string> = {};

    if (referencedKeys.size > 0) {
      const fields = await listParticipantFields(ctx, eventId);

      for (const field of fields) {
        if (isReservedVariableKey(field.key) || !referencedKeys.has(field.key)) continue;

        const value = formatAnswer(
          registration.fieldValues[field._id]?.value ?? null,
          field.options,
        );

        if (value) answersByKey[field.key] = value;
      }
    }

    return {
      template,
      participant: {
        id: registration._id,
        name: registration.attendeeName,
        email: registration.attendeeEmail,
        answersByKey,
      },
    };
  },
});

/** Create or update an Event's Badge Template with normalized layout and text settings, returning the saved document. */
export const saveTemplate = zMemberMutation({
  permission: "badges:manage",
  audit: { action: "Saved badge template", table: "badgeTemplates" },
  args: saveTemplateArgsSchema,
  handler: async (ctx, args) => {
    await requireEventWithMembership(ctx, args.eventId);

    const { eventId, opened, ...config } = args;

    const normalized = normalizeBadgeConfig(config);

    if (Result.isFailure(normalized)) {
      throw new ConvexError("Colour must be a #rrggbb hex value");
    }

    const patch = {
      ...normalized.success,
      updatedAt: Date.now(),
    };

    const existing = await getTemplateForEvent(ctx, eventId);

    if (existing) {
      refuseIfEditedMeanwhile(existing, opened, normalized.success, EDITED_MEANWHILE_PAGE_MESSAGE);
      await ctx.db.patch("badgeTemplates", existing._id, patch);

      return await ctx.db.get("badgeTemplates", existing._id);
    }

    const id = await ctx.db.insert("badgeTemplates", {
      eventId,
      sponsorLogos: [],
      ...patch,
    });

    return await ctx.db.get("badgeTemplates", id);
  },
});

async function requireTemplateForMutation(
  ctx: MutationCtx & Pick<MemberContext, "org" | "can">,
  eventId: Id<"events">,
): Promise<{ template: Doc<"badgeTemplates">; orgId: Id<"organizations"> }> {
  const event = await requireEventWithMembership(ctx, eventId);
  const template = await getTemplateForEvent(ctx, eventId);

  if (!template) throw new ConvexError("Save the badge template before adding sponsor logos");

  return { template, orgId: event.orgId };
}

function isUnclaimedTemplateUpload(
  upload: Doc<"badgeSponsorLogoUploads"> | null,
  eventId: Id<"events">,
  template: Doc<"badgeTemplates">,
): upload is Doc<"badgeSponsorLogoUploads"> {
  return (
    upload !== null &&
    upload.eventId === eventId &&
    upload.templateId === template._id &&
    upload.claimedStorageId === undefined
  );
}

/** Create an expiring Sponsor logo upload record for an Event's Badge Template and return its Convex upload URL and ID. */
export const generateSponsorUploadUrl = memberMutation({
  permission: "badges:manage",
  audit: false,
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const { template, orgId } = await requireTemplateForMutation(ctx, eventId);
    const now = Date.now();

    const uploadId = await ctx.db.insert("badgeSponsorLogoUploads", {
      orgId,
      eventId,
      templateId: template._id,
      pendingExpiresAt: pendingUploadExpiresAt(now),
      updatedAt: now,
    });

    return { uploadUrl: await ctx.storage.generateUploadUrl(), uploadId };
  },
});

/**
 * Attach an uploaded storage file to a pending Sponsor logo upload record, replacing any prior pending file on that upload.
 *
 * @throws {ConvexError} When the upload is not valid for the template, or the file no longer exists or is already in use elsewhere.
 */
export const registerSponsorLogoStorage = memberMutation({
  permission: "badges:manage",
  audit: false,
  args: {
    eventId: v.id("events"),
    storageId: v.id("_storage"),
    uploadId: v.id("badgeSponsorLogoUploads"),
  },
  handler: async (ctx, { eventId, storageId, uploadId }) => {
    const { template } = await requireTemplateForMutation(ctx, eventId);
    const upload = await ctx.db.get("badgeSponsorLogoUploads", uploadId);

    if (!isUnclaimedTemplateUpload(upload, eventId, template)) {
      throw new ConvexError("Sponsor logo upload is not valid for this template");
    }

    if (
      (await ctx.db.system.get("_storage", storageId)) === null ||
      (await isStorageInUse(ctx, storageId, {
        kind: "pendingUpload",
        upload: { table: "badgeSponsorLogoUploads", id: uploadId },
      }))
    ) {
      throw new ConvexError("Sponsor logo upload is not valid for this template");
    }

    if (upload.pendingStorageId && upload.pendingStorageId !== storageId) {
      await ctx.storage.delete(upload.pendingStorageId);
    }

    const now = Date.now();
    await ctx.db.patch("badgeSponsorLogoUploads", uploadId, {
      pendingStorageId: storageId,
      pendingExpiresAt: pendingUploadExpiresAt(now),
      updatedAt: now,
    });
  },
});

/**
 * Validate and claim a staged Sponsor logo upload, appending it to the Event's Badge Template.
 *
 * @throws {ConvexError} When the upload is not valid for the template, the logo limit is reached, or the file is missing, too large, or not an allowed image, so no audit entry is recorded.
 */
export const addSponsorLogo = memberMutation({
  permission: "badges:manage",
  audit: { action: "Added badge sponsor logo", table: "badgeTemplates" },
  args: {
    eventId: v.id("events"),
    storageId: v.id("_storage"),
    uploadId: v.id("badgeSponsorLogoUploads"),
  },
  handler: async (ctx, { eventId, storageId, uploadId }) => {
    const { template } = await requireTemplateForMutation(ctx, eventId);
    const upload = await ctx.db.get("badgeSponsorLogoUploads", uploadId);

    if (
      !isUnclaimedTemplateUpload(upload, eventId, template) ||
      upload.pendingStorageId !== storageId
    ) {
      throw new ConvexError("Sponsor logo upload is not valid for this template");
    }

    if (template.sponsorLogos.length >= MAX_SPONSOR_LOGOS) {
      await ctx.storage.delete(storageId);
      await ctx.db.delete("badgeSponsorLogoUploads", uploadId);
      throw new ConvexError(`You can add at most ${MAX_SPONSOR_LOGOS} sponsor logos`);
    }

    const validated = await validateImageStorage(ctx, storageId, SPONSOR_LOGO_MAX_BYTES);

    if (Result.isFailure(validated)) {
      throw new ConvexError(imageStorageRejectionMessage(validated.failure));
    }

    await ctx.db.patch("badgeSponsorLogoUploads", uploadId, {
      claimedStorageId: storageId,
      pendingStorageId: undefined,
      pendingExpiresAt: undefined,
      updatedAt: Date.now(),
    });
    await ctx.db.patch("badgeTemplates", template._id, {
      sponsorLogos: normalizeSponsorLogos([
        ...template.sponsorLogos,
        { storageId, order: template.sponsorLogos.length },
      ]),
      updatedAt: Date.now(),
    });
  },
});

/** Delete an unclaimed pending Sponsor logo file from storage and clear its pending state on the upload record. */
export const cleanupSponsorLogoUpload = memberMutation({
  permission: "badges:manage",
  audit: false,
  args: {
    eventId: v.id("events"),
    uploadId: v.id("badgeSponsorLogoUploads"),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, { eventId, uploadId, storageId }) => {
    const { template } = await requireTemplateForMutation(ctx, eventId);
    const upload = await ctx.db.get("badgeSponsorLogoUploads", uploadId);

    if (
      !isUnclaimedTemplateUpload(upload, eventId, template) ||
      upload.pendingStorageId !== storageId
    ) {
      return;
    }

    await ctx.storage.delete(storageId);
    await ctx.db.patch("badgeSponsorLogoUploads", uploadId, {
      pendingStorageId: undefined,
      pendingExpiresAt: undefined,
      updatedAt: Date.now(),
    });
  },
});

/** Remove a Sponsor logo from an Event's Badge Template, clean up its upload records, and delete unreferenced storage. */
export const removeSponsorLogo = memberMutation({
  permission: "badges:manage",
  audit: { action: "Removed badge sponsor logo", table: "badgeTemplates" },
  args: { eventId: v.id("events"), storageId: v.id("_storage") },
  handler: async (ctx, { eventId, storageId }) => {
    const { template } = await requireTemplateForMutation(ctx, eventId);

    if (!template.sponsorLogos.some((logo) => logo.storageId === storageId)) return;

    const uploads = await ctx.db
      .query("badgeSponsorLogoUploads")
      .withIndex("by_template_and_claimed_storage", (q) =>
        q.eq("templateId", template._id).eq("claimedStorageId", storageId),
      )
      .take(LIST_LIMIT);

    await Promise.all(
      uploads.map((upload) => ctx.db.delete("badgeSponsorLogoUploads", upload._id)),
    );

    await ctx.db.patch("badgeTemplates", template._id, {
      sponsorLogos: normalizeSponsorLogos(
        template.sponsorLogos.filter((logo) => logo.storageId !== storageId),
      ),
      updatedAt: Date.now(),
    });

    if (!(await isStorageInUse(ctx, storageId))) {
      await ctx.storage.delete(storageId);
    }
  },
});

/** Reorder an Event's Badge Template Sponsor logos after validating an exact permutation of existing storage IDs. */
export const reorderSponsorLogos = memberMutation({
  permission: "badges:manage",
  audit: { action: "Reordered badge sponsor logos", table: "badgeTemplates" },
  args: {
    eventId: v.id("events"),
    storageIds: v.array(v.id("_storage")),
  },
  handler: async (ctx, { eventId, storageIds }) => {
    const { template } = await requireTemplateForMutation(ctx, eventId);

    if (
      !isReorderOf(
        storageIds,
        template.sponsorLogos.map((logo) => logo.storageId),
      )
    ) {
      throw new ConvexError("Sponsor logo order is invalid");
    }

    await ctx.db.patch("badgeTemplates", template._id, {
      sponsorLogos: storageIds.map((storageId, order) => ({ storageId, order })),
      updatedAt: Date.now(),
    });
  },
});
