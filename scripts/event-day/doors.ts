/// <reference types="node" />
import { writeFile } from "node:fs/promises";
import type { ConvexClient } from "convex/browser";
import { Effect, Result, Schema } from "effect";
import type { Scope } from "effect";
import type { Page } from "playwright-core";
import { api } from "../../convex/_generated/api.js";
import type { Id } from "../../convex/_generated/dataModel.d.ts";
import { encodeQrCode } from "../../src/lib/qr-encoding.ts";
import { attempt, openTab, subscribe } from "./client.ts";
import type { Broken, Refused } from "./client.ts";
import { inBrowser } from "./browser.ts";
import type { EventKey } from "./cast.ts";
import { causeOf, note, timed } from "./ledger.ts";
import type { HeldTicket, Scan, ScanResult } from "./ledger.ts";
import { openEventPage } from "./organizer.ts";
import { reportProblem, waitFor } from "./world.ts";
import type { StoryError, World } from "./world.ts";

/** A helper at the door with their own signed-in connection. */
export type Helper = {
  readonly name: string;
  readonly client: ConvexClient;
  /** Drops this helper's connection as soon as their next scan has been sent, before its answer can arrive, and refuses new connections until `restore`. Finishes once the connection is down. */
  readonly cutDuringNextScan: Effect.Effect<void>;
  readonly restore: Effect.Effect<void>;
};

/** Nothing listens here, so a connection made while the network is down fails at once. */
const NOWHERE = "ws://127.0.0.1:9";

function losableNetwork() {
  const live = new Set<WebSocket>();
  let down = false;
  let onScanSent: (() => void) | undefined;

  class LosableWebSocket extends WebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(down ? NOWHERE : url, protocols);
      live.add(this);
      this.addEventListener("close", () => live.delete(this));
    }

    override send(data: Parameters<WebSocket["send"]>[0]) {
      super.send(data);

      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- A socket sends text or bytes, and Convex's messages are the text ones.
      if (typeof data === "string" && data.includes('"type":"Mutation"')) onScanSent?.();
    }
  }

  return {
    LosableWebSocket,
    cutDuringNextScan: Effect.callback<void>((resume) => {
      onScanSent = () => {
        onScanSent = undefined;
        down = true;

        for (const socket of live) socket.close();

        resume(Effect.void);
      };
    }),
    restore: Effect.sync(() => {
      down = false;
    }),
  };
}

const convexToken = Schema.Struct({ token: Schema.String });

const parseConvexToken = Schema.decodeUnknownSync(convexToken);

/** Opens a helper's check-in connection with the session of the browser `page` they signed in with, as the dashboard does. */
export const openHelper = Effect.fn("openHelper")(function* (
  world: World,
  name: string,
  page: Page,
) {
  const { LosableWebSocket, cutDuringNextScan, restore } = losableNetwork();
  const client = yield* openTab(world, { webSocketConstructor: LosableWebSocket });

  client.setAuth(async () => {
    /** Nobody is there to refresh the sign-in once the helper has closed their browser. */
    const reply = await page.request
      .get(`${world.services.appUrl}/api/auth/convex/token`)
      .catch((cause: unknown) => {
        if (page.isClosed()) return null;

        throw cause;
      });

    return reply?.ok() ? parseConvexToken(await reply.json()).token : null;
  });

  const helper: Helper = { name, client, cutDuringNextScan, restore };

  return helper;
});

/**
 * Opens a ticket page and keeps it open. `showQr` is what the person holds up when it is their turn.
 *
 * @returns What the person can do on their ticket page, or fails with `StoryError` when it never loads.
 */
export const openTicket = Effect.fn("openTicket")(function* (world: World, ticket: HeldTicket) {
  const client = yield* openTab(world);
  const { accessToken } = ticket;

  const latest = yield* subscribe(world, client, api.tickets.getByAccessToken, { accessToken });

  const page = yield* waitFor("Loading a ticket page", latest).pipe(
    timed(world.ledger, "Load a ticket page"),
  );

  if (page === null) {
    yield* reportProblem(world, `The ticket page of ${ticket.email} says the ticket is missing`);
  }

  return {
    showQr: attempt(world.ledger, "Show the ticket QR code", async () => {
      const { payload } = await client.action(api.ticketActions.issueRollingQrPayload, {
        accessToken,
      });

      return payload;
    }),
    seeRestriction: (kind: "suspended" | "void") =>
      waitFor(`${ticket.email}'s ticket page showing it is ${kind}`, () =>
        latest()?.restriction === kind ? kind : undefined,
      ),
    /** Waits for the ticket page itself to say this person is in, as they would see it. */
    seeCheckedIn: waitFor(
      `${ticket.email}'s ticket page showing them as checked in`,
      () => latest()?.checkedInAt ?? undefined,
      10_000,
    ),
  };
});

/** The check-in session a helper's page shows: the ID a scan must quote, and its name for an event with several. */
export type ShownSession = {
  readonly id: string | undefined;
  readonly name: string | null | undefined;
};

/**
 * Follows the active session of an event on a helper's check-in page.
 *
 * @returns A function that reads the session shown now, or fails with `StoryError` when the page never loads.
 */
export const watchSession = Effect.fn("watchSession")(function* (
  world: World,
  helper: Helper,
  event: EventKey,
): Effect.fn.Return<() => ShownSession, StoryError, Scope.Scope> {
  const eventId = eventIdOf(world, event);
  const latest = yield* subscribe(world, helper.client, api.events.queries.getById, { eventId });

  yield* waitFor(`${helper.name}'s check-in page`, () => latest() ?? undefined);

  return () => {
    const shown = latest();
    const active = shown?.checkInSessions.find(({ id }) => id === shown.activeCheckInSessionId);

    return { id: active?.id, name: world.events[event].sessions.length > 0 ? active?.name : null };
  };
});

/** Reads the ID the dashboard gave `event`. */
export function eventIdOf(world: World, event: EventKey) {
  const id = world.eventIds.get(event);

  if (id === undefined) throw new TypeError(`${event} has not been created yet`);

  return id;
}

type ScanRequest = {
  readonly event: EventKey;
  /** Reads the session the helper's page shows at the moment of the scan. */
  readonly readSession: () => ShownSession;
  readonly accessToken: string | null;
  readonly payload: string;
  readonly expected: Scan["expected"];
  readonly step?: string;
};

type AtDoor = Pick<ScanRequest, "event" | "accessToken" | "readSession">;

/** Searches the participants on the check-in page, as a helper does for someone without their phone. */
export const findAtDoor = (world: World, helper: Helper, event: EventKey, term: string) =>
  attempt(world.ledger, "Search for someone at the door", () =>
    helper.client.query(api.registrations.searchForCheckIn, {
      eventId: eventIdOf(world, event),
      term,
    }),
  );

/** Checks someone in from the search results instead of with their QR code. */
export const checkInByName = Effect.fn("checkInByName")(function* (
  world: World,
  helper: Helper,
  ticketId: Id<"tickets">,
  { event, accessToken, readSession }: AtDoor,
) {
  const session = readSession();

  const { alreadyCheckedIn } = yield* attempt(world.ledger, "Check someone in by name", () =>
    helper.client.mutation(api.tickets.checkInByTicketId, {
      eventId: eventIdOf(world, event),
      ticketId,
      expectedSessionId: session.id,
    }),
  );

  world.ledger.scans.push({
    event,
    session: session.name ?? null,
    accessToken,
    helper: helper.name,
    expected: ["checked in"],
    result: { kind: alreadyCheckedIn ? "already checked in" : "checked in" },
  });
});

/** Takes back a check-in made by mistake. */
export const undoCheckIn = Effect.fn("undoCheckIn")(function* (
  world: World,
  helper: Helper,
  ticketId: Id<"tickets">,
  { accessToken, readSession }: AtDoor,
) {
  const session = readSession();

  const { undone } = yield* attempt(world.ledger, "Undo a check-in", () =>
    helper.client.mutation(api.tickets.undoCheckIn, { ticketId, expectedSessionId: session.id }),
  );

  if (undone) world.ledger.undone.push({ accessToken, session: session.name ?? null });
  else yield* reportProblem(world, `${helper.name} undid a check-in and it stayed`);
});

/** What the helper's screen would say was wrong if the session had changed since their page loaded it. */
const SESSION_CHANGED = "check-in session changed";

/**
 * Scans one QR code and writes down what the helper's screen said.
 *
 * Being told that the session changed is right only if the helper's page soon shows another session than the one they scanned for.
 *
 * @returns What the helper's screen said, or fails with `Broken` when it got no answer.
 */
export const scan = Effect.fn("scan")(function* (
  world: World,
  helper: Helper,
  { event, readSession, accessToken, payload, expected, step = "Scan a ticket" }: ScanRequest,
): Effect.fn.Return<ScanResult, Broken> {
  const session = readSession();

  const result = yield* attempt(world.ledger, step, () =>
    helper.client.mutation(api.tickets.checkInWithRollingQr, {
      eventId: eventIdOf(world, event),
      payload,
      expectedSessionId: session.id,
    }),
  ).pipe(
    Effect.map(({ alreadyCheckedIn }): ScanResult => ({
      kind: alreadyCheckedIn ? "already checked in" : "checked in",
    })),
    Effect.catchTag("Refused", ({ message }) =>
      Effect.succeed<ScanResult>({ kind: "refused", message }),
    ),
  );

  const hasChanged =
    result.kind === "refused" && causeOf(result.message) === SESSION_CHANGED
      ? yield* waitFor(
          "The new session",
          () => readSession().id !== session.id || undefined,
          5_000,
        ).pipe(Effect.orElseSucceed(() => false))
      : false;

  world.ledger.scans.push({
    event,
    session: session.name ?? null,
    accessToken,
    helper: helper.name,
    expected: hasChanged ? [SESSION_CHANGED] : expected,
    result,
  });

  return result;
});

/** Whether someone was let in to `session` earlier, by what helpers saw. */
const isLetIn = ({ ledger }: World, accessToken: string, session: string | null) =>
  ledger.scans.some(
    (earlier) =>
      earlier.accessToken === accessToken &&
      earlier.session === session &&
      earlier.result.kind === "checked in",
  );

/**
 * Lets someone in: they show their code, a helper scans it, and both screens agree. If the session has just changed, the helper scans them once more.
 *
 * @returns Nothing, or fails with `StoryError` when a page stops responding, `Refused` when there is no QR code to show and `Broken` when a request fails.
 */
export const admit = Effect.fn("admit")(function* (
  world: World,
  helper: Helper,
  readSession: () => ShownSession,
  ticket: HeldTicket,
): Effect.fn.Return<void, Refused | Broken | StoryError, Scope.Scope> {
  const { showQr, seeCheckedIn } = yield* openTicket(world, ticket);

  for (const isLastTry of [false, true]) {
    const payload: string | null = yield* showQr;

    if (payload === null) {
      return yield* reportProblem(world, `${ticket.email} has no QR code before being checked in`);
    }

    const result: ScanResult = yield* scan(world, helper, {
      event: ticket.event,
      readSession,
      accessToken: ticket.accessToken,
      payload,
      expected: [
        isLetIn(world, ticket.accessToken, readSession().name ?? null)
          ? "already checked in"
          : "checked in",
      ],
    });

    if (result.kind !== "refused") {
      yield* seeCheckedIn;

      return;
    }

    if (isLastTry || causeOf(result.message) !== SESSION_CHANGED) return;
  }
}, Effect.scoped);

const FRAME = { width: 640, height: 480 } as const;

/** Draws `text` as a QR code in a one-frame Y4M video, the format Chromium's fake camera plays. */
export function qrVideo(text: string): Buffer {
  const { modules } = Result.getOrThrow(encodeQrCode(text, "M"));
  const quiet = 4;
  const scale = Math.floor(FRAME.height / (modules.size + quiet * 2));
  const left = Math.floor((FRAME.width - modules.size * scale) / 2);
  const top = Math.floor((FRAME.height - modules.size * scale) / 2);
  const light = Buffer.alloc(FRAME.width * FRAME.height, 235);

  for (let y = 0; y < modules.size * scale; y += 1) {
    for (let x = 0; x < modules.size * scale; x += 1) {
      if (modules.get(Math.floor(y / scale), Math.floor(x / scale)))
        light[(top + y) * FRAME.width + left + x] = 16;
    }
  }

  const colour = Buffer.alloc((FRAME.width * FRAME.height) / 2, 128);

  return Buffer.concat([
    Buffer.from(`YUV4MPEG2 W${FRAME.width} H${FRAME.height} F10:1 Ip A1:1 C420jpeg\nFRAME\n`),
    light,
    colour,
  ]);
}

/**
 * Scans one ticket with the real check-in page and a camera pointed at its QR code.
 *
 * @returns Nothing, or fails with `StoryError` when a page never shows the check-in, `Refused` when there is no QR code to show and `Broken` when a request fails.
 */
export const scanWithCamera = Effect.fn("scanWithCamera")(function* (
  world: World,
  page: Page,
  helper: string,
  cameraFile: string,
  ticket: HeldTicket,
) {
  const { showQr, seeCheckedIn } = yield* openTicket(world, ticket);
  const payload = yield* showQr;

  if (payload === null) {
    return yield* reportProblem(world, `${ticket.email} has no QR code before being checked in`);
  }

  yield* inBrowser(world, "Scan a ticket with a camera", async () => {
    await writeFile(cameraFile, qrVideo(payload));
    await openEventPage(world, page, ticket.event, "/check-in");
    await page.getByText("Checked in", { exact: true }).first().waitFor();
  });
  yield* seeCheckedIn;

  world.ledger.reached.add("a real browser scanned a ticket with its camera");
  world.ledger.scans.push({
    event: ticket.event,
    session: null,
    accessToken: ticket.accessToken,
    helper,
    expected: ["checked in"],
    result: { kind: "checked in" },
  });
  yield* note(world.ledger, `${ticket.email} was scanned by a real browser's camera`);
}, Effect.scoped);
