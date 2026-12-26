import type { Value } from "convex/values";
import { convexToJson, jsonToConvex } from "convex/values";
import { Result } from "effect";
import { z } from "zod";
import { parseJson } from "@/shared/json";

/** The Better Auth session a fake Convex connection is signed in with, or `null` when it is signed out. */
export type ServerSession = string | null;

type Query = { udfPath: string; args: Value };

const claims = z.object({ sessionId: z.string() });

const clientMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("Connect") }),
  z.object({ type: z.literal("Authenticate"), value: z.string().optional() }),
  z.object({
    type: z.literal("ModifyQuerySet"),
    newVersion: z.number(),
    modifications: z.array(
      z.discriminatedUnion("type", [
        z.object({
          type: z.literal("Add"),
          queryId: z.number(),
          udfPath: z.string(),
          args: z.array(z.json()),
        }),
        z.object({ type: z.literal("Remove"), queryId: z.number() }),
      ]),
    ),
  }),
  z.object({ type: z.literal("Mutation") }),
  z.object({ type: z.literal("Event") }),
]);

const parsed = (text: string) => Result.getOrThrow(parseJson(text));

function encodedTimestamp(timestamp: number) {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setUint32(0, timestamp, true);

  return btoa(String.fromCharCode(...bytes));
}

/**
 * Stands in for Convex's sync server, so a test can run the real Convex client: it answers every
 * subscription with `answer` for the session the connection is signed in with, and again whenever
 * that session changes. Stub the returned `WebSocket` as the global, and steer it through `server`.
 *
 * While `isHoldingResults` is set, it accepts tokens but leaves queries unanswered until `sendResults`.
 */
export function fakeConvexServer(answer: (query: Query, session: ServerSession) => Value) {
  const connections = new Set<Connection>();
  const signedIn: ServerSession[] = [];

  const server = {
    isDown: false,
    isHoldingResults: false,
    /** The sessions the server was told to sign in, in order. */
    signedIn,
    drop() {
      server.isDown = true;

      for (const connection of connections) connection.drop();
    },
    restore() {
      server.isDown = false;
      window.dispatchEvent(new Event("online"));
    },
    sendResults() {
      server.isHoldingResults = false;

      for (const connection of connections) connection.transition();
    },
    /** Delivers the answers for `session` to the subscriptions the server still knows, as a reply sent before the connection's session changed does. */
    sendLateResults(session: ServerSession) {
      for (const connection of connections) connection.transition({}, session);
    },
    /** Refuses the token the connection signed in with, as the server does once it has expired. */
    rejectToken() {
      for (const connection of connections) connection.rejectToken();
    },
  };

  class Connection {
    static readonly OPEN = 1;
    readyState = 0;
    onopen: (() => void) | undefined;
    onmessage: ((event: { data: string }) => void) | undefined;
    onclose: ((event: { code: number; reason: string }) => void) | undefined;
    onerror: (() => void) | undefined;
    session: ServerSession = null;
    version = { querySet: 0, identity: 0, ts: encodedTimestamp(0) };
    sent = 0;
    readonly queries = new Map<number, Query>();

    constructor() {
      setTimeout(() => {
        if (server.isDown) {
          this.drop();

          return;
        }

        this.readyState = 1;
        connections.add(this);
        this.onopen?.();
      }, 0);
    }

    drop() {
      connections.delete(this);
      this.readyState = 3;
      this.onclose?.({ code: 1000, reason: "" });
    }

    close() {
      this.drop();
    }

    send(data: string) {
      if (this.readyState !== 1) return;

      const message = clientMessage.parse(parsed(data));

      switch (message.type) {
        case "Connect":
        case "Mutation":
        case "Event":
          break;
        case "Authenticate":
          this.session = message.value
            ? claims.parse(parsed(atob(message.value.split(".")[1] ?? ""))).sessionId
            : null;
          server.signedIn.push(this.session);
          this.transition({ identity: this.version.identity + 1 });
          break;
        case "ModifyQuerySet":
          for (const change of message.modifications) {
            if (change.type === "Remove") {
              this.queries.delete(change.queryId);
            } else {
              this.queries.set(change.queryId, {
                udfPath: change.udfPath,
                args: jsonToConvex(change.args[0] ?? {}),
              });
            }
          }

          this.transition({ querySet: message.newVersion });
          break;
      }
    }

    rejectToken() {
      this.onmessage?.({
        data: JSON.stringify({
          type: "AuthError",
          error: "Token expired",
          baseVersion: this.version.identity - 1,
          authUpdateAttempted: true,
        }),
      });
    }

    transition(change: Partial<Connection["version"]> = {}, lateSession?: ServerSession) {
      this.sent += 1;
      const startVersion = this.version;
      const endVersion = { ...startVersion, ...change, ts: encodedTimestamp(this.sent) };
      this.version = endVersion;

      const session = lateSession === undefined ? this.session : lateSession;

      const modifications =
        server.isHoldingResults && lateSession === undefined
          ? []
          : [...this.queries].map(([queryId, query]) => ({
              type: "QueryUpdated",
              queryId,
              value: convexToJson(answer(query, session)),
              logLines: [],
              journal: null,
            }));

      const data = JSON.stringify({ type: "Transition", startVersion, endVersion, modifications });

      setTimeout(() => {
        if (this.readyState === 1) this.onmessage?.({ data });
      }, 0);
    }
  }

  return { WebSocket: Connection, server };
}
