import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { findAppUrl } from "./lib/appUrl";
import { requireAdminOrganization } from "./lib/auth";
import {
  buildDiscordTestPayload,
  buildDiscordWebhookPayload,
  parseDiscordWebhookUrl,
  type DiscordBrand,
  type DiscordWebhookPayload,
} from "./lib/discordWebhook";
import {
  normalizeDiscordWebhookEventTypes,
  discordWebhookEventType,
  type DiscordWebhookEventType,
} from "./lib/discordWebhookEvents";

type DiscordWebhookTarget = {
  webhookId: Id<"discordWebhooks">;
  url: string;
  brand: DiscordBrand;
};

type DiscordWebhookDeliveryContext = {
  webhookId: Id<"discordWebhooks">;
  url: string;
  enabledEvents: DiscordWebhookEventType[];
  brand: DiscordBrand;
  event: {
    name: string;
    startDate?: number;
    endDate?: number;
    location?: string;
    registeredCount: number;
    waitlistCount: number;
  };
  eventId: Id<"events">;
  appUrl: string | null;
};

const DELIVERY_ATTEMPTS = 3;

// Delays before attempts 2 and 3. A 429 uses Discord's own Retry-After instead.
const RETRY_DELAYS_MS = [2_000, 10_000] as const;
const MAX_RETRY_DELAY_MS = 60_000;
const ERROR_MAX_CHARS = 300;
const DISCORD_WEBHOOK_IN_TEXT = /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/\S+/giu;

type DeliveryOutcome =
  | { ok: true }
  | { ok: false; status: number; retryAfterMs: number; error: string };

async function brandFor(ctx: QueryCtx, org: Doc<"organizations">) {
  const [iconUrl, logoUrl] = await Promise.all([
    org.iconStorageId ? ctx.storage.getUrl(org.iconStorageId) : Promise.resolve(null),
    org.logoStorageId ? ctx.storage.getUrl(org.logoStorageId) : Promise.resolve(null),
  ]);

  return {
    name: org.name,
    accentColor: org.accentColor,
    iconUrl,
    logoUrl,
  };
}

async function discordWebhookForOrg(ctx: QueryCtx, orgId: Doc<"organizations">["_id"]) {
  // There is one Discord webhook per Organisation. `.unique()` enforces that
  // invariant and surfaces an unexpected duplicate instead of hiding it.
  return await ctx.db
    .query("discordWebhooks")
    .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
    .unique();
}

/** The admin's webhook and delivery status, or null when none is configured. */
export const get = query({
  args: {},
  handler: async (ctx) => {
    const org = await requireAdminOrganization(ctx);

    return await discordWebhookForOrg(ctx, org._id);
  },
});

/**
 * Saves the Organisation's one webhook. An empty URL removes it; changing the
 * URL clears the old delivery status so the UI never shows another endpoint's
 * result.
 */
export const update = mutation({
  args: {
    url: v.string(),
    enabledEvents: v.array(discordWebhookEventType),
  },
  handler: async (ctx, args) => {
    const org = await requireAdminOrganization(ctx);
    const existing = await discordWebhookForOrg(ctx, org._id);
    const trimmed = args.url.trim();

    if (!trimmed) {
      if (existing) await ctx.db.delete("discordWebhooks", existing._id);

      return;
    }

    const url = parseDiscordWebhookUrl(trimmed);

    if (!url) throw new ConvexError("Enter a Discord webhook URL");

    const enabledEvents = normalizeDiscordWebhookEventTypes(args.enabledEvents);
    const now = Date.now();

    if (!existing) {
      await ctx.db.insert("discordWebhooks", {
        orgId: org._id,
        url,
        enabledEvents,
        updatedAt: now,
      });

      return;
    }

    if (existing.url !== url) {
      await ctx.db.patch("discordWebhooks", existing._id, {
        url,
        enabledEvents,
        lastAttemptAt: undefined,
        lastSuccessAt: undefined,
        lastError: undefined,
        updatedAt: now,
      });

      return;
    }

    await ctx.db.patch("discordWebhooks", existing._id, { enabledEvents, updatedAt: now });
  },
});

/** The webhook URL and brand for the admin-only test action, or null. */
export const testTarget = internalQuery({
  args: {},
  handler: async (ctx) => {
    const org = await requireAdminOrganization(ctx);
    const webhook = await discordWebhookForOrg(ctx, org._id);

    if (!webhook) return null;

    const url = parseDiscordWebhookUrl(webhook.url);

    if (!url) {
      throw new ConvexError("The saved Discord webhook URL is invalid. Save it again.");
    }

    return {
      webhookId: webhook._id,
      url,
      brand: await brandFor(ctx, org),
    };
  },
});

/**
 * Posts a test message to the saved URL without retrying. The admin sees the
 * failure, and the delivery status records it like a real delivery.
 */
// testTarget authorises the admin before returning the URL.
// eslint-disable-next-line @convex-dev/require-access-control
export const sendTest = action({
  args: {},
  handler: async (ctx) => {
    const target: DiscordWebhookTarget | null = await ctx.runQuery(
      internal.discordWebhooks.testTarget,
      {},
    );

    if (!target) throw new ConvexError("Save a Discord webhook URL first");

    const outcome = await postDiscordWebhook(target.url, buildDiscordTestPayload(target.brand));

    if (!outcome.ok) {
      await ctx.runMutation(internal.discordWebhooks.recordDelivery, {
        webhookId: target.webhookId,
        url: target.url,
        success: false,
        error: outcome.error,
      });
      throw new ConvexError(outcome.error);
    }

    await ctx.runMutation(internal.discordWebhooks.recordDelivery, {
      webhookId: target.webhookId,
      url: target.url,
      success: true,
    });
  },
});

/**
 * The safe facts a delivery needs. It deliberately omits attendee emails,
 * contact emails, Participant Field answers, ticket tokens and registrations'
 * stored values.
 */
export const deliveryContext = internalQuery({
  args: {
    orgId: v.id("organizations"),
    eventId: v.id("events"),
  },
  handler: async (ctx, args) => {
    const [webhook, event, org] = await Promise.all([
      discordWebhookForOrg(ctx, args.orgId),
      ctx.db.get("events", args.eventId),
      ctx.db.get("organizations", args.orgId),
    ]);

    if (!webhook || !event || !org || event.orgId !== org._id) return null;

    const url = parseDiscordWebhookUrl(webhook.url);

    if (!url) return null;

    return {
      webhookId: webhook._id,
      url,
      enabledEvents: webhook.enabledEvents,
      brand: await brandFor(ctx, org),
      event: {
        name: event.name,
        startDate: event.startDate,
        endDate: event.endDate,
        location: event.location,
        registeredCount: event.registeredCount,
        waitlistCount: event.waitlistCount,
      },
      eventId: event._id,
      appUrl: findAppUrl() ?? null,
    };
  },
});

/**
 * Sends one webhook delivery. Only confirmed rejections (429/5xx) are retried;
 * a timeout or network failure has an unknown outcome and is reported instead,
 * because Discord may already have posted the message.
 */
export const deliver = internalAction({
  args: {
    orgId: v.id("organizations"),
    eventId: v.id("events"),
    kind: discordWebhookEventType,
    participantName: v.string(),
    attempt: v.number(),
  },
  handler: async (ctx, args) => {
    const context: DiscordWebhookDeliveryContext | null = await ctx.runQuery(
      internal.discordWebhooks.deliveryContext,
      {
        orgId: args.orgId,
        eventId: args.eventId,
      },
    );

    if (!context || !context.enabledEvents.includes(args.kind)) return;

    const dashboardPath = args.kind === "registration.created" ? "participants" : "waitlist";

    const dashboardUrl = context.appUrl
      ? `${context.appUrl}/dashboard/events/${context.eventId}/${dashboardPath}`
      : undefined;

    const payload = buildDiscordWebhookPayload(context.brand, {
      kind: args.kind,
      participantName: args.participantName,
      name: context.event.name,
      startDate: context.event.startDate,
      endDate: context.event.endDate,
      location: context.event.location,
      registeredCount: context.event.registeredCount,
      waitlistCount: context.event.waitlistCount,
      url: dashboardUrl,
    });

    const outcome = await postDiscordWebhook(context.url, payload);

    if (outcome.ok) {
      await ctx.runMutation(internal.discordWebhooks.recordDelivery, {
        webhookId: context.webhookId,
        url: context.url,
        success: true,
      });

      return;
    }

    const isRetryable = outcome.status === 429 || outcome.status >= 500;

    if (isRetryable && args.attempt + 1 < DELIVERY_ATTEMPTS) {
      // Record the failing attempt now, so the settings screen shows the error
      // during the retry window rather than only after the last attempt.
      await ctx.runMutation(internal.discordWebhooks.recordDelivery, {
        webhookId: context.webhookId,
        url: context.url,
        success: false,
        error: outcome.error,
      });

      const delayMs =
        outcome.status === 429
          ? outcome.retryAfterMs
          : (RETRY_DELAYS_MS[args.attempt] ?? RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]);

      await ctx.scheduler.runAfter(delayMs, internal.discordWebhooks.deliver, {
        ...args,
        attempt: args.attempt + 1,
      });

      return;
    }

    await ctx.runMutation(internal.discordWebhooks.recordDelivery, {
      webhookId: context.webhookId,
      url: context.url,
      success: false,
      error: outcome.error,
    });
  },
});

/**
 * Records the outcome of one attempt. Errors never contain the webhook URL.
 * `url` is the endpoint the attempt used: a save that replaces the URL keeps the
 * same row, so an older in-flight request must not write its result onto the
 * new endpoint's status.
 */
export const recordDelivery = internalMutation({
  args: {
    webhookId: v.id("discordWebhooks"),
    url: v.string(),
    success: v.boolean(),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const webhook = await ctx.db.get("discordWebhooks", args.webhookId);

    if (!webhook || parseDiscordWebhookUrl(webhook.url) !== args.url) return;

    const now = Date.now();

    if (args.success) {
      await ctx.db.patch("discordWebhooks", args.webhookId, {
        lastAttemptAt: now,
        lastSuccessAt: now,
        lastError: undefined,
      });

      return;
    }

    const error = (args.error ?? "Discord delivery failed")
      .replaceAll(DISCORD_WEBHOOK_IN_TEXT, "[Discord webhook]")
      .slice(0, ERROR_MAX_CHARS);

    await ctx.db.patch("discordWebhooks", args.webhookId, {
      lastAttemptAt: now,
      lastError: error,
    });
  },
});

async function discardBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => {});
}

async function retryAfterMs(response: Response): Promise<number> {
  const header = Number.parseFloat(response.headers.get("retry-after") ?? "");

  if (Number.isFinite(header) && header > 0) {
    // The header is authoritative; don't leave the body unread.
    await discardBody(response);

    return Math.min(header * 1_000, MAX_RETRY_DELAY_MS);
  }

  let retryAfter: number | undefined;

  try {
    const body: { retry_after?: number } = await response.json();
    retryAfter = body.retry_after;
  } catch {
    // A 429 without a readable body still retries after the default delay.
  }

  await discardBody(response);

  if (retryAfter !== undefined && Number.isFinite(retryAfter) && retryAfter > 0) {
    return Math.min(retryAfter * 1_000, MAX_RETRY_DELAY_MS);
  }

  return RETRY_DELAYS_MS[0];
}

async function postDiscordWebhook(
  url: string,
  payload: DiscordWebhookPayload,
): Promise<DeliveryOutcome> {
  let response: Response;

  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      // A Discord webhook never redirects; refusing one keeps a compromised
      // response from steering the request to another host.
      redirect: "error",
      // A stalled Discord response must become a retryable failure, not an
      // action that runs until Convex's own timeout.
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // The request may have reached Discord before the timeout or connection
    // failure. Retrying could post the same signup twice, so leave the outcome
    // unknown and let the admin retry with the test button.
    return {
      ok: false,
      status: 0,
      retryAfterMs: RETRY_DELAYS_MS[0],
      error: "Could not reach Discord",
    };
  }

  if (response.ok) return { ok: true };

  if (response.status === 429) {
    const retryDelay = await retryAfterMs(response);

    return {
      ok: false,
      status: 429,
      retryAfterMs: retryDelay,
      error: "Discord rate limited the request",
    };
  }

  await discardBody(response);

  return {
    ok: false,
    status: response.status,
    retryAfterMs: RETRY_DELAYS_MS[0],
    error: `Discord responded with ${response.status}`,
  };
}
