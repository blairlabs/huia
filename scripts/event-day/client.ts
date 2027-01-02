/// <reference types="node" />
import { request } from "node:http";
import { availableParallelism } from "node:os";
import { ConvexClient } from "convex/browser";
import { ConvexError } from "convex/values";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { solveChallenge } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/pbkdf2";
import { Clock, Data, Effect, Option, Queue, Schema } from "effect";
import { api } from "../../convex/_generated/api.js";
import { convexErrorMessage } from "../../shared/convex-error.ts";
import { causeOf, timed } from "./ledger.ts";
import type { Ledger } from "./ledger.ts";
import type { EventDayServices } from "./services.ts";
import type { World } from "./world.ts";

/** Failure returned when the app turns someone away with a message, which `causeOf` can explain. */
export class Refused extends Data.TaggedError("Refused")<{
  readonly operation: string;
  readonly reason: "Refused";
  readonly message: string;
}> {}

/** Failure returned when the app breaks instead of answering, such as a server error. */
export class Broken extends Data.TaggedError("Broken")<{
  readonly operation: string;
  readonly reason: "UnexpectedFailure";
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Makes the failure for a reply whose status a page would not know what to do with. */
export function unexpectedReply(operation: string, status: number, body = ""): Broken {
  return new Broken({
    operation,
    reason: "UnexpectedFailure",
    message: `${operation} broke: HTTP ${status} ${body.slice(0, 300)}`.trim(),
    cause: undefined,
  });
}

/**
 * Runs one request a page would make, timing it as `step` and noting any refusal in the ledger.
 *
 * @returns The reply, or fails with `Refused` when the app turned the request away and `Broken` when it did not answer properly.
 */
export function attempt<A>(
  ledger: Ledger,
  step: string,
  send: () => Promise<A>,
): Effect.Effect<A, Refused | Broken> {
  return Effect.tryPromise({
    try: send,
    catch: (cause) => {
      const refusal = cause instanceof ConvexError ? convexErrorMessage(cause) : null;

      if (cause instanceof Refused || cause instanceof Broken) return cause;

      if (refusal !== null)
        return new Refused({ operation: step, reason: "Refused", message: refusal });

      const detail = cause instanceof Error ? cause.message : "unknown failure";

      return new Broken({
        operation: step,
        reason: "UnexpectedFailure",
        message: `${step} broke: ${detail}`,
        cause,
      });
    },
  }).pipe(
    timed(ledger, step),
    Effect.tapErrorTag("Refused", ({ message }) =>
      Effect.sync(() => {
        ledger.refusals.push({ step, message, cause: causeOf(message) });
      }),
    ),
  );
}

/** Opens the live connection that an open tab keeps to Convex. Closing the scope closes the tab. */
export function openTab(
  world: Pick<World, "services">,
  options?: ConstructorParameters<typeof ConvexClient>[1],
) {
  return Effect.acquireRelease(
    Effect.sync(() => new ConvexClient(world.services.convexUrl, { logger: false, ...options })),
    (client) => Effect.promise(() => client.close()),
  );
}

/** Nothing listens here, so a connection made while the network is down fails at once. */
const NOWHERE = "ws://127.0.0.1:9";

/** A connection to give a Convex client, and the switches that break and mend it. */
export type LosableNetwork = {
  readonly LosableWebSocket: typeof WebSocket;
  /** Drops the connection when the answer to the next request arrives, before the app sees it, and refuses new ones until `restore`. Finishes once the connection is down. */
  readonly loseNextAnswer: Effect.Effect<void>;
  readonly restore: Effect.Effect<void>;
};

/** Makes a connection that can lose the answer to a mutation or action. Cutting it any sooner may stop the server before it has done anything, which would prove nothing about a second try. */
export function losableNetwork(): LosableNetwork {
  const live = new Set<WebSocket>();
  let down = false;
  let onAnswer: (() => void) | undefined;

  class LosableWebSocket extends WebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(down ? NOWHERE : url, protocols);
      live.add(this);
      this.addEventListener("close", () => live.delete(this));
      /** Added before Convex's own listener, so it can keep the answer from it. */
      this.addEventListener("message", (event) => {
        const data: unknown = event.data;

        // oxlint-disable-next-line anti-slop/no-runtime-typeof -- A socket gets text or bytes, and Convex's messages are the text ones.
        if (!onAnswer || typeof data !== "string") return;

        if (!/"type":"(?:Mutation|Action)Response"/.test(data)) return;

        event.stopImmediatePropagation();
        onAnswer();
      });
    }
  }

  return {
    LosableWebSocket,
    loseNextAnswer: Effect.callback<void>((resume) => {
      onAnswer = () => {
        onAnswer = undefined;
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

/** Does `work`, and cuts the connection for three seconds from the moment its first answer is on the way. */
export const whileCutOff = <A, E, R>(
  { loseNextAnswer, restore }: Pick<LosableNetwork, "loseNextAnswer" | "restore">,
  work: Effect.Effect<A, E, R>,
): Effect.Effect<void, E, R> =>
  Effect.all(
    [
      /** First in the list, so that it is ready before the request is sent. */
      loseNextAnswer.pipe(Effect.andThen(Effect.sleep("3 seconds")), Effect.andThen(restore)),
      work,
    ],
    { concurrency: "unbounded", discard: true },
  );

/** Keeps a query live, as `useQuery` does, and returns a function that reads its latest result. */
export function subscribe<Query extends FunctionReference<"query">>(
  world: World,
  client: ConvexClient,
  query: Query,
  args: FunctionArgs<Query>,
) {
  return Effect.acquireRelease(
    Effect.sync(() => {
      let latest: FunctionReturnType<Query> | undefined;

      const stop = client.onUpdate(
        query,
        args,
        (value) => {
          latest = value;
        },
        (error) => {
          world.ledger.problems.push(`A live query failed: ${error.message}`);
        },
      );

      return { stop, latest: () => latest };
    }),
    ({ stop }) => Effect.sync(stop),
  ).pipe(Effect.map(({ latest }) => latest));
}

/** Source addresses other than 127.0.0.1 only work on Linux, so elsewhere everyone shares one connection. */
export const CAN_USE_SEPARATE_ADDRESSES = process.platform === "linux";

/** Same value as `VERIFICATION_CODE_REQUEST_PATH`, whose module Node cannot load outside the app's bundler. */
export const VERIFICATION_CODE_PATH = "/api/verification-code";

const REPLY_TIMEOUT_MS = 60_000;

type Reply = { readonly status: number; readonly body: string };

type CodeForm = { readonly eventSlug: string; readonly email: string; readonly altcha: string };

function postFrom(address: string, url: string, origin: string, form: CodeForm): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const sent = request(
      url.replace("//localhost", "//127.0.0.1"),
      {
        method: "POST",
        signal: AbortSignal.timeout(REPLY_TIMEOUT_MS),
        localAddress: CAN_USE_SEPARATE_ADDRESSES ? address : undefined,
        headers: { "content-type": "application/json", origin, host: new URL(origin).host },
      },
      (response) => {
        let text = "";

        response.setEncoding("utf8");
        response.on("data", (chunk: string) => (text += chunk));
        response.on("end", () => resolve({ status: response.statusCode ?? 0, body: text }));
      },
    );

    sent.on("error", reject);
    sent.end(JSON.stringify(form));
  });
}

/** One proof of work for each half of the machine's cores, so other work on it can go on. */
const SOLVERS = Math.max(2, Math.floor(availableParallelism() / 2));

/** Node solves each proof on its thread pool, whose size it reads the first time it is used. */
process.env.UV_THREADPOOL_SIZE ??= String(SOLVERS + 2);

type SolvedCheck = { readonly altcha: string; readonly issuedAt: number };

/** The app accepts a solved check for five minutes after it hands out the puzzle, and a large crowd can keep this computer solving for over a minute. */
const SPAM_CHECK_FRESH_MS = 4 * 60_000;

/**
 * Starts solving `count` "I'm not a robot" checks and returns a way to take the next solved one.
 *
 * Each real visitor's own phone does this work while they type. Here one machine stands in for all the phones, so it starts early; otherwise the swarm would arrive at the speed of this processor.
 */
export const solveSpamChecksAhead = Effect.fn("solveSpamChecksAhead")(function* (
  services: EventDayServices,
  ledger: Ledger,
  count: number,
) {
  const solved = yield* Queue.unbounded<SolvedCheck, Refused | Broken>();
  const client = yield* openTab({ services });

  const solve = Effect.gen(function* () {
    const issuedAt = yield* Clock.currentTimeMillis;

    const challenge = yield* attempt(ledger, "Load the spam check", () =>
      client.mutation(api.verificationCodes.altchaChallenge, {}),
    );

    const solution = yield* attempt(
      ledger,
      "Solve the spam check (one computer for the whole crowd)",
      () => solveChallenge({ challenge, deriveKey }),
    );

    yield* Queue.offer(solved, {
      altcha: Buffer.from(JSON.stringify({ challenge, solution })).toString("base64"),
      issuedAt,
    });
  }).pipe(
    /** Without checks nobody can register, so everyone waiting for one hears of the failure. */
    Effect.catchTags({
      Refused: (cause) => Queue.fail(solved, cause),
      Broken: (cause) => Queue.fail(solved, cause),
    }),
  );

  yield* Effect.replicateEffect(solve, count, { concurrency: SOLVERS, discard: true }).pipe(
    Effect.forkScoped,
  );

  ledger.workarounds.set(
    "Spam checks solved before the rush, because one computer stands in for everyone's phones",
    count,
  );

  const scope = yield* Effect.scope;

  /** Taking one starts another, so there are always enough for people who try again. Like the widget on the page, it throws away a check that is about to expire. */
  const next = Effect.andThen(Effect.forkIn(solve, scope), Queue.take(solved)).pipe(
    Effect.zip(Clock.currentTimeMillis),
    Effect.repeat({ until: ([{ issuedAt }, now]) => now - issuedAt < SPAM_CHECK_FRESH_MS }),
    Effect.map(([{ altcha }]) => altcha),
  );

  return { next };
});

const decodeCodeAnswer = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Union([
      Schema.Struct({ verificationRequest: Schema.String }),
      Schema.Struct({ message: Schema.String }),
    ]),
  ),
);

/**
 * Asks for a verification code through the app's own endpoint, from `address`.
 *
 * @returns The verification request to send with the code, or fails with `Refused` or `Broken`, as `attempt` does.
 */
export const requestCode = Effect.fn("requestCode")(function* (
  world: World,
  form: { readonly eventSlug: string; readonly email: string; readonly address: string },
) {
  const { appUrl } = world.services;
  const altcha = yield* world.nextSpamCheck;

  return yield* attempt(world.ledger, "Ask for a verification code", async () => {
    const reply = await postFrom(form.address, `${appUrl}${VERIFICATION_CODE_PATH}`, appUrl, {
      eventSlug: form.eventSlug,
      email: form.email,
      altcha,
    });

    const answer = decodeCodeAnswer(reply.body);

    if (Option.isSome(answer)) {
      if ("verificationRequest" in answer.value) return answer.value.verificationRequest;

      if (reply.status < 500) {
        throw new Refused({
          operation: "Ask for a verification code",
          reason: "Refused",
          message: answer.value.message,
        });
      }
    }

    throw unexpectedReply("Ask for a verification code", reply.status, reply.body);
  });
});
