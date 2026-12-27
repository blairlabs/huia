/// <reference types="node" />
import { open, writeFile } from "node:fs/promises";
import type { ConvexClient } from "convex/browser";
import { Effect, Result, Schema } from "effect";
import type { Scope } from "effect";
import type { Page } from "playwright-core";
import { api } from "../../convex/_generated/api.js";
import type { Id } from "../../convex/_generated/dataModel.d.ts";
import { encodeQrCode } from "../../src/lib/qr-encoding.ts";
import { attempt, losableNetwork, openTab, subscribe } from "./client.ts";
import type { Broken, Refused } from "./client.ts";
import { inBrowser } from "./browser.ts";
import type { EventKey } from "./cast.ts";
import { causeOf, note, timed } from "./ledger.ts";
import type { HeldTicket, Scan, ScanResult } from "./ledger.ts";
import { openEventPage } from "./organizer.ts";
import { reportProblem, waitFor } from "./world.ts";
import type { RuleInfo } from "./rules.ts";
import type { StoryError, World } from "./world.ts";

/** A helper at the door with their own signed-in connection. */
export type Helper = {
  readonly name: string;
  readonly client: ConvexClient;
  /** Drops this helper's connection as soon as their next request has been sent, before its answer can arrive, and refuses new connections until `restore`. Finishes once the connection is down. */
  readonly cutDuringNextRequest: Effect.Effect<void>;
  readonly restore: Effect.Effect<void>;
};

const convexToken = Schema.Struct({ token: Schema.String });

const parseConvexToken = Schema.decodeUnknownSync(convexToken);

/** Opens a helper's check-in connection with the session of the browser `page` they signed in with, as the dashboard does. */
export const openHelper = Effect.fn("openHelper")(function* (
  world: World,
  name: string,
  page: Page,
) {
  const { LosableWebSocket, cutDuringNextRequest, restore } = losableNetwork();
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

  const helper: Helper = { name, client, cutDuringNextRequest, restore };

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

/** Whether someone was already let in to another session of an event that has several. */
const isInAnySession = ({ events, ledger }: World, { event, accessToken }: HeldTicket) =>
  events[event].sessions.length > 0 &&
  ledger.scans.some(
    (earlier) => earlier.accessToken === accessToken && earlier.result.kind === "checked in",
  );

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
    let payload: string | null = yield* showQr;

    /** A page shows no code while its owner is checked in, so between two sessions they stand there until the next one starts. */
    for (
      let tries = 0;
      payload === null && tries < 20 && isInAnySession(world, ticket);
      tries += 1
    ) {
      yield* Effect.sleep("1 second");
      payload = yield* showQr;
    }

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

/** A camera pointed at nothing. */
const blankFrame = () => Buffer.alloc(FRAME.width * FRAME.height, 235);

/** Draws `text` as a QR code in a one-frame Y4M video, the format Chromium's fake camera plays. */
export function qrVideo(text: string): Buffer {
  const { modules } = Result.getOrThrow(encodeQrCode(text, "M"));
  const quiet = 4;
  const scale = Math.floor(FRAME.height / (modules.size + quiet * 2));
  const left = Math.floor((FRAME.width - modules.size * scale) / 2);
  const top = Math.floor((FRAME.height - modules.size * scale) / 2);
  const light = blankFrame();

  for (let y = 0; y < modules.size * scale; y += 1) {
    for (let x = 0; x < modules.size * scale; x += 1) {
      if (modules.get(Math.floor(y / scale), Math.floor(x / scale)))
        light[(top + y) * FRAME.width + left + x] = 16;
    }
  }

  return videoOf(light);
}

function videoOf(light: Buffer): Buffer {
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

/** Puts another picture in front of a camera that is already playing `cameraFile`. The file keeps its place on disk, because the browser holds it open. */
async function pointCameraAt(cameraFile: string, picture: Buffer): Promise<void> {
  const file = await open(cameraFile, "r+");

  try {
    await file.write(picture, 0, picture.length, 0);
  } finally {
    await file.close();
  }
}

const OFFLINE: RuleInfo = {
  name: "A helper whose phone is offline is told so",
  severity: "major",
  experience:
    "A helper scans a ticket and nothing happens on screen. They can't tell whether the person is in, or that their phone has lost the network.",
};

/** How long the outage lasts. The QR code scanned during it still works afterwards. */
const OUTAGE_MS = 12_000;

/** Reads the first words about the connection that a helper can really see: on screen and not still fading in. */
const readConnectionNote = (page: Page) =>
  page.evaluate(() => {
    const about = /offline|connection|connecting|network|check-in failed/i;

    const saying = [...document.querySelectorAll("body *:not(script, style)")].find((element) => {
      const { top, bottom, left, right } = element.getBoundingClientRect();

      return (
        [...element.childNodes].some(
          (node) => node.nodeType === Node.TEXT_NODE && about.test(node.textContent ?? ""),
        ) &&
        bottom > 0 &&
        top < window.innerHeight &&
        right > 0 &&
        left < window.innerWidth &&
        element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      );
    });

    return saying?.textContent ?? null;
  });

/** What one scene needs to take a real check-in page offline. */
type RealDoor = {
  readonly page: Page;
  readonly helper: string;
  readonly cameraFile: string;
  readonly setNetworkDown: (goDown: boolean) => Promise<void>;
};

const readQr = Effect.fnUntraced(function* (world: World, ticket: HeldTicket) {
  const { showQr, seeCheckedIn } = yield* openTicket(world, ticket);
  const payload = yield* showQr;

  if (payload === null) {
    yield* reportProblem(world, `${ticket.email} has no QR code before being checked in`);
  }

  const seeIn = seeCheckedIn.pipe(
    Effect.as(true),
    Effect.orElseSucceed(() => false),
  );

  return { payload, seeIn };
});

const recordOfflineScan = (world: World, helper: string, ticket: HeldTicket) => {
  world.ledger.scans.push({
    event: ticket.event,
    session: null,
    accessToken: ticket.accessToken,
    helper,
    expected: ["checked in"],
    result: { kind: "checked in" },
  });
};

/** Takes the network away from a helper's open check-in page, scans one ticket, and gives it back. */
export const scanWithoutNetwork = Effect.fn("scanWithoutNetwork")(function* (
  world: World,
  { page, helper, cameraFile, setNetworkDown }: RealDoor,
  ticket: HeldTicket,
) {
  const { payload, seeIn } = yield* readQr(world, ticket);

  if (payload === null) return;

  const told = yield* inBrowser(world, "Scan a ticket while offline", async () => {
    /** The helper is looking at the camera's picture, so a message has to be visible from there. */
    await page.locator("video").scrollIntoViewIfNeeded();
    await setNetworkDown(true);

    const cutAt = Date.now();

    await pointCameraAt(cameraFile, qrVideo(payload));

    let seen: { readonly note: string; readonly afterMs: number } | null = null;

    while (Date.now() - cutAt < OUTAGE_MS) {
      const connectionNote = await readConnectionNote(page);

      if (connectionNote !== null) seen ??= { note: connectionNote, afterMs: Date.now() - cutAt };

      await page.waitForTimeout(200);
    }

    /** The ticket is out of sight before the network returns, so a check-in after that came from the scan made offline. */
    await pointCameraAt(cameraFile, videoOf(blankFrame()));
    await page.waitForTimeout(1_000);
    await setNetworkDown(false);

    return seen;
  });

  if (told === null) {
    world.violations.push({
      rule: OFFLINE,
      found: `${helper}'s check-in page had no network for ${OUTAGE_MS / 1000} seconds and said nothing about it, with a ticket in front of the camera`,
    });
  } else {
    yield* note(
      world.ledger,
      `${helper} saw "${told.note}" ${(told.afterMs / 1000).toFixed(1)} s after losing the network`,
    );
  }

  if (!(yield* seeIn)) {
    return yield* reportProblem(
      world,
      `${ticket.email} was scanned while ${helper} was offline and was still not checked in 10 seconds after the network came back`,
    );
  }

  world.ledger.reached.add("a real browser scanned a ticket while it was offline");
  recordOfflineScan(world, helper, ticket);
}, Effect.scoped);

const LOST_SCAN: RuleInfo = {
  name: "A scan made offline is kept, or the helper is told it is lost",
  severity: "major",
  experience:
    "A helper scans someone in without a network, reloads the page because nothing happens, and never learns that the person was not checked in.",
};

/** Listens to the page's own QR code reader, which runs in a worker, so that a scan is known to have been read while nothing can reach Huia. */
async function listenToQrReader(page: Page) {
  const readers = await Promise.all(
    page.workers().map(
      async (worker) =>
        await worker.evaluateHandle(() => {
          const answer = globalThis.postMessage.bind(globalThis);
          const read: string[] = [];

          Object.assign(globalThis, {
            postMessage: (message: { readonly value?: string | null }) => {
              if (message.value) read.push(message.value);

              answer(message);
            },
          });

          return read;
        }),
    ),
  );

  /** Waits until the reader has read `payload`, for as long as a helper would hold the ticket up. */
  return async (payload: string) => {
    for (let tries = 0; tries < 50; tries += 1) {
      const codes = await Promise.all(readers.map(async (read) => await read.jsonValue()));

      if (codes.flat().includes(payload)) return true;

      await page.waitForTimeout(200);
    }

    return false;
  };
}

/** Scans a ticket without a network, reloads the page as a helper would when nothing happens, and opens it again once the network is back. */
export const reloadWithoutNetwork = Effect.fn("reloadWithoutNetwork")(function* (
  world: World,
  { page, helper, cameraFile, setNetworkDown }: RealDoor,
  ticket: HeldTicket,
) {
  const { payload, seeIn } = yield* readQr(world, ticket);

  if (payload === null) return;

  const { isRead, isWarned } = yield* inBrowser(
    world,
    "Reload the check-in page while offline",
    async () => {
      const warnings: string[] = [];

      /** Chromium only asks before leaving a page that someone has touched. */
      await page.getByRole("textbox", { name: "Search participants" }).click();
      /** On a phone the search is below the camera, and Chromium pauses a video that is off screen. */
      await page.locator("video").scrollIntoViewIfNeeded();
      page.once("dialog", (dialog) => {
        warnings.push(dialog.type());
        void dialog.accept();
      });

      const hasRead = await listenToQrReader(page);

      await setNetworkDown(true);
      await pointCameraAt(cameraFile, qrVideo(payload));

      const scanned = await hasRead(payload);

      /** The page handles the code as soon as it is read. */
      await page.waitForTimeout(500);
      await page.evaluate(() => window.location.reload()).catch(() => null);
      await page.waitForTimeout(2_000);
      await pointCameraAt(cameraFile, videoOf(blankFrame()));
      await setNetworkDown(false);
      await openEventPage(world, page, ticket.event, "/check-in");

      return { isRead: scanned, isWarned: warnings.length > 0 };
    },
  );

  if (!isRead) {
    return yield* reportProblem(world, `${helper}'s camera never read the ticket shown offline`);
  }

  world.ledger.reached.add("a helper reloaded the page after a scan made offline");

  if (yield* seeIn) return recordOfflineScan(world, helper, ticket);

  yield* note(
    world.ledger,
    `A scan made offline was lost when ${helper} reloaded, ${isWarned ? "after" : "without"} Chromium asking first`,
  );

  if (!isWarned) {
    world.violations.push({
      rule: LOST_SCAN,
      found: `${helper} scanned ${ticket.email} offline and reloaded the page: the scan was lost, Chromium did not ask first, and nothing said so`,
    });
  }
}, Effect.scoped);
