/// <reference types="node" />
import { createServer, request } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Effect } from "effect";
import { LOOPBACK_HOST } from "../lib/urls.ts";

/** What goes wrong when Huia asks Stripe something: an answer that takes five seconds, or none at all. */
export type StripeTrouble = "slow" | "down";

const SLOW_MS = 5_000;

type Received = {
  readonly incoming: IncomingMessage;
  readonly body: Buffer;
  readonly reply: ServerResponse;
};

/** Listens on `port` until the scope closes and hands every request over once it has arrived in full. */
const listen = (port: number, receive: (received: Received) => void) =>
  Effect.acquireRelease(
    Effect.callback<ReturnType<typeof createServer>>((resume) => {
      const server = createServer((incoming, reply) => {
        const chunks: Buffer[] = [];

        incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
        incoming.on("end", () => receive({ incoming, body: Buffer.concat(chunks), reply }));
      });

      /** The port was free a moment ago, so a failure here is not one a run can get over. */
      server.once("error", (cause) => resume(Effect.die(cause)));
      server.listen(port, LOOPBACK_HOST, () => resume(Effect.succeed(server)));
    }),
    (server) =>
      Effect.callback<void>((resume) => {
        server.close(() => resume(Effect.void));
        server.closeAllConnections();
      }),
  );

/** Sends a request on to `target` with its own headers, except that `host` is the target's: the emulator builds the payment page's address from it. */
const passOn = (target: string, { incoming, body, reply }: Received) => {
  const { host } = new URL(target);

  const forwarded = request(
    `${target}${incoming.url ?? ""}`,
    { method: incoming.method, headers: { ...incoming.headers, host } },
    (answer) => {
      if (reply.headersSent) return void answer.resume();

      reply.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(reply);
    },
  );

  forwarded.on("error", () => reply.destroy());
  forwarded.end(body);
};

/** Finds the entry whose email address or payment session a request mentions. */
const mentionedIn = <Value>(entries: ReadonlyMap<string, Value>, { incoming, body }: Received) => {
  const text = `${incoming.url ?? ""} ${body.toString()}`;

  return [...entries].find(
    ([who]) => text.includes(who) || text.includes(encodeURIComponent(who)),
  )?.[1];
};

/**
 * Passes Huia's requests on to the Stripe emulator at `stripeUrl`.
 *
 * @returns The trouble to cause, by an email address or payment session. Only requests that mention it are affected, so the rest of the day goes on.
 */
export const openStripeLine = Effect.fn("openStripeLine")(function* (
  port: number,
  stripeUrl: string,
) {
  const trouble = new Map<string, StripeTrouble>();

  yield* listen(port, (received) => {
    const kind = mentionedIn(trouble, received);

    if (kind === "down") received.reply.destroy();
    else setTimeout(() => passOn(stripeUrl, received), kind === "slow" ? SLOW_MS : 0);
  });

  return trouble;
});

/**
 * Passes the Stripe emulator's webhooks on to Huia at `siteUrl`.
 *
 * @returns How many milliseconds to hold webhooks back, by payment session. The emulator is told at once that they arrived, because it waits for that before it answers Huia.
 */
export const openWebhookLine = Effect.fn("openWebhookLine")(function* (
  port: number,
  siteUrl: string,
) {
  const delays = new Map<string, number>();

  yield* listen(port, (received) => {
    const delay = mentionedIn(delays, received);

    if (delay === undefined) return passOn(siteUrl, received);

    received.reply.writeHead(200).end();
    setTimeout(() => passOn(siteUrl, received), delay);
  });

  return delays;
});
