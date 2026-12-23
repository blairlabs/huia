/// <reference types="node" />
import { createServer } from "node:http";
import path from "node:path";
import { Workerd } from "@alchemy.run/cloudflare-runtime/core/workerd";
import { runViteBuildChild } from "@alchemy.run/cloudflare/Workers/ViteChild";
import { NodeHttpClient, NodeHttpServer } from "@effect/platform-node";
import { Console, Data, Effect, Layer, Schedule, Stream } from "effect";
import { Command } from "effect/cli";
import {
  HttpClient,
  HttpClientRequest,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { clientIpHeaderName } from "../shared/auth.ts";
import { HEALTH_PATH, SECURITY_HEADERS } from "../src/lib/web-server.ts";
import { exitWith, runCommandLine, runScript } from "./lib/cli.ts";
import { ROOT } from "./lib/convex.ts";
import { LOOPBACK_HOST, loopbackUrl } from "./lib/urls.ts";

/** From this date the runtime has Node's APIs, and puts the Worker's settings in `process.env`. */
const COMPATIBILITY_DATE = "2026-11-17";

/** What Alchemy adds to every Worker it deploys. */
const COMPATIBILITY_FLAGS = ["new_module_registry"];

const PROXY_SECRET = "check-worker-proxy-secret";
const VISITOR = "203.0.113.30";
const SIGN_IN_URL = "https://sign-in.example.org/";
const REQUEST_ID = "18f348237fbd6def";
const LOG_TIMEOUT = "5 seconds";
const ANSWER_TIMEOUT = "10 seconds";

class WorkerCheckError extends Data.TaggedError("WorkerCheckError")<{
  readonly operation: "buildWorker" | "startWorker" | "checkWorker";
  readonly reason: "BuildFailed" | "NoServerBundle" | "StartFailed" | "WrongBehaviour";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/**
 * Builds the Worker as `Cloudflare.Website.Vite` does during a deploy, without a stack or an account.
 *
 * @returns The Worker's modules, entry first, or `WorkerCheckError` when the build fails or has no server part.
 */
const buildWorker = Effect.fn("buildWorker")(
  function* () {
    const { serverBundle } = yield* runViteBuildChild(
      {
        rootDir: ROOT,
        env: {},
        main: path.join(ROOT, "src/worker.ts"),
        compatibilityDate: COMPATIBILITY_DATE,
        compatibilityFlags: [...COMPATIBILITY_FLAGS, "nodejs_compat"],
        viteEnvironments: undefined,
        mode: undefined,
      },
      (_channel, line) => Console.log(line),
    );

    if (!serverBundle) {
      return yield* new WorkerCheckError({
        operation: "buildWorker",
        reason: "NoServerBundle",
        message: "The Worker build has no server part. Check the plugins in vite.config.ts.",
      });
    }

    return serverBundle.files
      .filter((file) => path.extname(file.path) === ".js")
      .map((file) => ({ name: file.path, esModule: Buffer.from(file.content).toString() }));
  },
  Effect.catchTags({
    BundleError: (cause) => buildFailed(cause),
    PlatformError: (cause) => buildFailed(cause),
  }),
);

function buildFailed(cause: { readonly message: string }) {
  return Effect.fail(
    new WorkerCheckError({
      operation: "buildWorker",
      reason: "BuildFailed",
      message: `The Worker could not be built. ${cause.message}`,
      cause,
    }),
  );
}

type WorkerModules = Effect.Success<ReturnType<typeof buildWorker>>;

/**
 * Starts the built Worker in workerd until the scope closes.
 *
 * @returns Its URL, or `WorkerCheckError` when it does not start.
 */
const startWorker = Effect.fn("startWorker")(
  function* (
    modules: WorkerModules,
    env: Readonly<Record<string, string>>,
    onOutput: (chunk: string) => void,
  ) {
    const workerd = yield* Workerd.Workerd;

    const { http = 0 } = yield* workerd.serve(
      {
        sockets: [
          { name: "http", address: `${LOOPBACK_HOST}:0`, service: { name: "huia" }, http: {} },
        ],
        services: [
          { name: "network", network: { allow: ["local"] } },
          {
            name: "huia",
            worker: {
              modules,
              compatibilityDate: COMPATIBILITY_DATE,
              compatibilityFlags: COMPATIBILITY_FLAGS,
              bindings: Object.entries(env).map(([name, text]) => ({ name, text })),
              globalOutbound: { name: "network" },
            },
          },
        ],
      },
      {},
      { onOutput },
    );

    return loopbackUrl(http);
  },
  Effect.catchTags({
    ConfigError: (cause) => startFailed(cause),
    SystemError: (cause) => startFailed(cause),
  }),
);

function startFailed(cause: { readonly message: string }) {
  return Effect.fail(
    new WorkerCheckError({
      operation: "startWorker",
      reason: "StartFailed",
      message: `The Worker did not start. ${cause.message}`,
      cause,
    }),
  );
}

/**
 * Stands in for Convex until the scope closes. A sign-in request is told where to go, and every other
 * one fails, the auth ones with an answer that ends only after the Worker has passed its start on.
 *
 * @returns Its URL and the visitor addresses the Worker sent with sign-in requests.
 */
const serveConvexStandIn = Effect.fn("serveConvexStandIn")(function* () {
  const visitors: (string | undefined)[] = [];
  const node = createServer();

  const server = yield* NodeHttpServer.make(() => node, { port: 0, host: LOOPBACK_HOST }).pipe(
    Effect.orDie,
  );

  const failure = Stream.fromArray([`{"code":"[Request ID: ${REQUEST_ID}] Server Error"`, "}"]);

  yield* server.serve(
    Effect.gen(function* () {
      const { url, headers } = yield* HttpServerRequest.HttpServerRequest;

      if (url === "/api/auth/sign-in") {
        visitors.push(headers[clientIpHeaderName(PROXY_SECRET)]);

        return HttpServerResponse.jsonUnsafe({ redirect: true, url: SIGN_IN_URL });
      }

      if (!url.startsWith("/api/auth/")) return HttpServerResponse.empty({ status: 500 });

      return HttpServerResponse.stream(
        failure.pipe(Stream.schedule(Schedule.spaced("300 millis")), Stream.encodeText),
        { status: 500, contentType: "application/json" },
      );
    }),
  );
  yield* Effect.addFinalizer(() => Effect.sync(() => node.closeAllConnections()));

  return { url: HttpServer.formatAddress(server.address), visitors };
});

type Expected = {
  readonly status: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
};

/** Requests `pathname` and lists what differs from `expected` or from the security headers, or that no answer came. */
const checkAnswer = Effect.fn("checkAnswer")(
  function* (
    url: string,
    pathname: string,
    expected: Expected,
    headers: Readonly<Record<string, string>> = {},
  ) {
    const response = yield* HttpClient.execute(
      HttpClientRequest.get(`${url}${pathname}`, { headers }),
    );

    const body = yield* response.text;
    const problems: string[] = [];

    if (response.status !== expected.status) {
      problems.push(`${pathname} answered ${response.status}, not ${expected.status}`);
    }

    for (const [name, value] of Object.entries({ ...SECURITY_HEADERS, ...expected.headers })) {
      const actual = response.headers[name.toLowerCase()];

      if (actual !== value) problems.push(`${pathname} has ${name}: ${actual}, not ${value}`);
    }

    if (expected.body !== undefined && body !== expected.body) {
      problems.push(`${pathname} answered "${body.slice(0, 100)}", not "${expected.body}"`);
    }

    return problems;
  },
  Effect.timeout(ANSWER_TIMEOUT),
  (effect, _url, pathname) => {
    const noAnswer = ({ message }: { readonly message: string }) =>
      Effect.succeed([`${pathname} gave no answer: ${message}`]);

    return Effect.catchTags(effect, { HttpClientError: noAnswer, TimeoutError: noAnswer });
  },
);

/** Waits for a log line that holds each of `parts`, and reports it when it never comes. */
const checkLogLine = Effect.fn("checkLogLine")(function* (
  output: readonly string[],
  parts: readonly string[],
) {
  const isLogged = Effect.sync(() =>
    output
      .join("")
      .split("\n")
      .some((line) => parts.every((part) => line.includes(part))),
  );

  const logged = yield* isLogged.pipe(
    Effect.repeat({ until: (found) => found, schedule: Schedule.spaced("50 millis") }),
    Effect.timeoutOrElse({ duration: LOG_TIMEOUT, orElse: () => Effect.succeed(false) }),
  );

  return logged ? [] : [`no log line has ${parts.join(" and ")}`];
});

/** Lists what the running Worker does wrong. */
const checkBehaviour = Effect.fn("checkBehaviour")(function* (modules: WorkerModules) {
  const output: string[] = [];
  const convex = yield* serveConvexStandIn();

  const env = {
    VITE_APP_URL: "https://huia.example.org",
    VITE_CONVEX_URL: convex.url,
    VITE_CONVEX_SITE_URL: convex.url,
    HUIA_AUTH_PROXY_SECRET: PROXY_SECRET,
  };

  const url = yield* startWorker(modules, env, (chunk) => output.push(chunk));

  const problems = [
    yield* checkAnswer(url, HEALTH_PATH, { status: 200, body: "ok" }),
    yield* checkAnswer(url, "/dashboard", { status: 200 }),
    yield* checkAnswer(url, "/login/", { status: 307, headers: { location: "/login" } }),
    yield* checkAnswer(url, "/missing", { status: 404 }),
    yield* checkAnswer(url, "/login", { status: 500 }),
    yield* checkLogLine(output, ['"Page could not be loaded"', '"route":"/login"']),
    yield* checkAnswer(
      url,
      "/api/auth/sign-in",
      { status: 302, headers: { location: SIGN_IN_URL } },
      { "sec-fetch-mode": "navigate", "cf-connecting-ip": VISITOR, "x-forwarded-for": "10.0.0.1" },
    ),
    convex.visitors.join() === VISITOR
      ? []
      : [`Convex was sent the visitor address "${convex.visitors.join()}", not "${VISITOR}"`],
    yield* checkAnswer(url, "/api/auth/failing", { status: 500 }),
    yield* checkLogLine(output, ['"Convex answered with a server error"', REQUEST_ID]),
  ];

  const invalidSecret = { ...env, HUIA_AUTH_PROXY_SECRET: "not a header name" };

  problems.push(
    yield* startWorker(modules, invalidSecret, () => {}).pipe(
      Effect.as(["it starts with a HUIA_AUTH_PROXY_SECRET that cannot name a header"]),
      Effect.catchTag("WorkerCheckError", ({ message }) =>
        Effect.succeed(message.includes("HUIA_AUTH_PROXY_SECRET has characters") ? [] : [message]),
      ),
    ),
  );

  return problems.flat();
}, Effect.scoped);

const checkWorker = Command.make(
  "check-worker",
  {},
  Effect.fn(function* () {
    const modules = yield* buildWorker();
    const problems = yield* checkBehaviour(modules);

    if (problems.length > 0) {
      return yield* new WorkerCheckError({
        operation: "checkWorker",
        reason: "WrongBehaviour",
        message: [
          "The Worker built, but does not behave like the Bun server:",
          ...problems.map((problem) => `- ${problem}`),
          "Check src/worker.ts, src/lib/worker-handler.ts and the plugins in vite.config.ts.",
        ].join("\n"),
      });
    }

    const bytes = modules.reduce((total, { esModule }) => total + Buffer.byteLength(esModule), 0);

    yield* Console.log(
      `The Worker works in workerd: ${modules.length} modules, ${(bytes / 1e6).toFixed(1)} MB.`,
    );
  }),
).pipe(
  Command.withDescription(
    "Build the Cloudflare Worker and check it in workerd, without a Cloudflare account.",
  ),
);

runScript(
  runCommandLine(checkWorker).pipe(
    Effect.catchTag("WorkerCheckError", exitWith(1)),
    Effect.provide(Layer.merge(Workerd.WorkerdLive, NodeHttpClient.layerNodeHttp)),
  ),
);
