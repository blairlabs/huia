import { Effect } from "effect";
import type { ConvexClient } from "convex/browser";
import type { FunctionArgs } from "convex/server";
import { api } from "../../convex/_generated/api.js";
import type { EventPlan } from "./cast.ts";
import { attempt } from "./client.ts";
import type { World } from "./world.ts";

type Settings = Omit<FunctionArgs<typeof api.events.edit.update>, "eventId" | "slug">;

/**
 * Creates and opens an event that only one scene needs.
 *
 * @returns Its ID, and the day as everyone else sees it except that this event stands in for the tasting. Its tickets and payments are written down apart, for the scene to check.
 */
export const openPassingEvent = Effect.fn("openPassingEvent")(function* (
  world: World,
  organizer: ConvexClient,
  { name, slug }: { readonly name: string; readonly slug: string },
  settings: Settings,
) {
  const eventId = yield* attempt(world.ledger, "Create an event", async () => {
    const id = await organizer.mutation(api.events.edit.create, { name });

    await organizer.mutation(api.events.edit.update, { eventId: id, slug, ...settings });
    await organizer.mutation(api.events.lifecycle.setStatus, {
      eventId: id,
      from: "draft",
      status: "open",
    });

    return id;
  });

  world.ledger.passingEvents.push(name);

  const plan: EventPlan = {
    key: "tasting",
    name,
    slug,
    capacity: settings.capacity ?? null,
    priceCents: settings.ticketPriceCents ?? 0,
    discountCodes: [],
    sessions: [],
  };

  const here: World = {
    ...world,
    ledger: {
      ...world.ledger,
      tickets: [],
      payments: [],
      waitlisted: [],
      outcomes: new Map(),
    },
    events: { ...world.events, tasting: plan },
    eventIds: new Map([...world.eventIds, ["tasting", eventId]]),
  };

  return { eventId, here };
});
