/// <reference types="node" />
import path from "node:path";
import { parseEnv } from "node:util";
import {
  Clock,
  Config,
  Console,
  Data,
  Effect,
  Fiber,
  FileSystem,
  Match,
  Option,
  Predicate,
  Result,
  Schedule,
  Schema,
  Stream,
} from "effect";
import type { Cause } from "effect";
import { Command } from "effect/cli";
import { FetchHttpClient, HttpClient } from "effect/http";
import type { HttpClientError } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { parseJson } from "../shared/json.ts";
import type { JsonValue } from "../shared/json.ts";
import { exitWith, runCommandLine, runScript } from "./lib/cli.ts";
import { configErrorMessage } from "./lib/configError.ts";
import { ENV_LOCAL, ROOT } from "./lib/convex.ts";
import { errnoCode, failWithErrno } from "./lib/errno.ts";
import { isRecord } from "./lib/json.ts";
import { runCommand } from "./lib/runCommand.ts";
import { loopbackUrl } from "./lib/urls.ts";

const concurrencySchema = Schema.Trim.pipe(
  Schema.decodeTo(Schema.FiniteFromString),
  Schema.check(Schema.isInt(), Schema.isGreaterThan(0)),
);

const benchConfig = Config.all({
  port: Config.Port("BENCH_PORT").pipe(Config.withDefault(3111)),
  concurrencies: Config.Array(concurrencySchema, "BENCH_CONCURRENCIES").pipe(
    Config.withDefault([1, 10, 50]),
  ),
  loadSeconds: Config.schema(Schema.Int.check(Schema.isGreaterThan(0)), "BENCH_LOAD_SECONDS").pipe(
    Config.withDefault(20),
  ),
  idleSeconds: Config.Finite("BENCH_IDLE_SECONDS").pipe(Config.withDefault(60)),
  coldRuns: Config.Int("BENCH_COLD_RUNS").pipe(Config.withDefault(5)),
  eventSlug: Config.String("BENCH_EVENT_SLUG").pipe(Config.withDefault("wrenfield-tech-night")),
  image: Config.option(Config.String("BENCH_IMAGE")),
  memory: Config.String("BENCH_MEMORY").pipe(Config.withDefault("512m")),
  cpus: Config.String("BENCH_CPUS").pipe(Config.withDefault("1")),
});

/** Benchmark settings read from the `BENCH_*` environment variables. */
export type BenchConfig = Config.Success<typeof benchConfig>;

const FORCE_KILL_AFTER = "5 seconds";
const K6_THRESHOLDS_FAILED = 99;
const REQUEST_TIMEOUT = "2 seconds";
const START_TIMEOUT_MS = 30_000;
const WARM_REQUESTS = 21;
const CLOCK_TICKS = 100;
const PAGE_BYTES = 4096;
const MEGABYTE = 1024 * 1024;

/** CPU time and resident memory of a process at one moment. */
export type Sample = { cpuSeconds: number; rssBytes: number };

type LoadPoint = {
  concurrency: number;
  requests: number;
  rps: number;
  p95: number;
  p99: number;
  cpuPerRequestMs: number;
  meanRssMb: number;
  peakRssMb: number;
  peakCgroupMb: number | null;
  exit: string;
};

type Report = {
  coldStartMs: number[];
  idle: { rssMb: number; cpuSeconds: number };
  load: LoadPoint[];
};

const K6_SCRIPT = `
import http from "k6/http";
import { Trend, Counter } from "k6/metrics";

const BASE = __ENV.BASE_URL;
const MIX = (__ENV.MIX || "event,event,event,health,dashboard").split(",");
const ROUTES = {
  event: BASE + "/events/" + __ENV.EVENT_SLUG,
  health: BASE + "/health",
  dashboard: BASE + "/dashboard",
};

export const options = {
  vus: Number(__ENV.CONC),
  duration: __ENV.DURATION,
  discardResponseBodies: true,
  summaryTrendStats: ["p(95)", "p(99)"],
  thresholds: { http_req_failed: ["rate==0"] },
};

const trends = Object.fromEntries(Object.keys(ROUTES).map((name) => [name, new Trend("page_" + name, true)]));

let counter = 0;

export default function () {
  const name = MIX[counter++ % MIX.length];
  const res = http.get(ROUTES[name], { responseCallback: http.expectedStatuses(200) });
  trends[name].add(res.timings.duration);
}

export function handleSummary(data) {
  return { [__ENV.SUMMARY_PATH]: JSON.stringify(data.metrics) };
}
`;

/** Failure returned when the benchmark cannot read its settings or Convex URLs, or create its work directory. */
export class BenchSetupError extends Data.TaggedError("BenchSetupError")<{
  readonly operation: "readBenchConfig" | "localEnv" | "writeK6Script";
  readonly reason: "InvalidConfig" | "ConvexUrlsMissing" | "EnvLocalUnreadable" | "WorkDirFailed";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Failure returned when a measurement cannot be read from `/proc` or the cgroup filesystem. */
export class ProcReadError extends Data.TaggedError("ProcReadError")<{
  readonly operation: "readProc" | "peakRssMb" | "peakCgroupMb";
  readonly reason: "ReadFailed" | "FieldMissing";
  readonly pid: number;
  readonly errorCode: string | undefined;
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Failure returned when the server under test or its Docker container does not start, answer or report status. */
export class BenchServerError extends Data.TaggedError("BenchServerError")<{
  readonly operation: "docker" | "startServer" | "waitFor" | "request";
  readonly reason:
    | "DockerMissing"
    | "DockerFailed"
    | "SpawnFailed"
    | "Exited"
    | "Timeout"
    | "RequestFailed";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Failure returned when k6 cannot run, fails its thresholds, or leaves no usable summary. */
export class K6Error extends Data.TaggedError("K6Error")<{
  readonly operation: "runK6";
  readonly reason:
    | "MissingExecutable"
    | "SpawnFailed"
    | "ThresholdFailed"
    | "NonZeroExit"
    | "KilledBySignal"
    | "SummaryUnreadable"
    | "SummaryInvalid";
  readonly concurrency: number;
  readonly exitCode: number | null;
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Failure returned by a benchmark phase, carrying how the server exited. */
export class BenchRunError extends Data.TaggedError("BenchRunError")<{
  readonly operation: "benchmark";
  readonly reason: "ServerFailed";
  readonly message: string;
  readonly cause: unknown;
}> {}

type StepError = BenchServerError | ProcReadError | K6Error;

type ConvexEnv = { VITE_CONVEX_URL: string; VITE_CONVEX_SITE_URL: string };

/**
 * Read the benchmark's settings from the `BENCH_*` environment variables.
 *
 * @returns The settings, or `BenchSetupError` naming the first variable whose value is not accepted.
 */
export const readBenchConfig = benchConfig.pipe(
  Effect.catchTag("ConfigError", (cause) =>
    Effect.fail(
      new BenchSetupError({
        operation: "readBenchConfig",
        reason: "InvalidConfig",
        message: configErrorMessage(cause),
        cause,
      }),
    ),
  ),
);

const convexUrlsConfig = Config.all({
  convexUrl: Config.option(Config.String("VITE_CONVEX_URL")),
  convexSiteUrl: Config.option(Config.String("VITE_CONVEX_SITE_URL")),
});

/**
 * Read the Convex URLs the server needs from the environment, falling back to `envFile`.
 *
 * @returns The URLs, or `BenchSetupError` when `envFile` cannot be read or either URL is missing.
 */
export const localEnv = Effect.fn("localEnv")(function* (envFile: string = ENV_LOCAL) {
  const fs = yield* FileSystem.FileSystem;

  const text = yield* fs.readFileString(envFile).pipe(
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("")),
    Effect.catchTag(
      "PlatformError",
      failWithErrno(
        ({ errorCode, cause }) =>
          new BenchSetupError({
            operation: "localEnv",
            reason: "EnvLocalUnreadable",
            message: `${envFile} could not be read (${errorCode ?? "unknown error"}). Fix its permissions and retry.`,
            cause,
          }),
      ),
    ),
  );

  const fromFile = parseEnv(text);
  const fromEnv = yield* convexUrlsConfig.pipe(Effect.catchTag("ConfigError", Effect.die));
  const convexUrl = Option.getOrElse(fromEnv.convexUrl, () => fromFile.VITE_CONVEX_URL);

  const convexSiteUrl = Option.getOrElse(
    fromEnv.convexSiteUrl,
    () => fromFile.VITE_CONVEX_SITE_URL,
  );

  if (!convexUrl || !convexSiteUrl) {
    return yield* new BenchSetupError({
      operation: "localEnv",
      reason: "ConvexUrlsMissing",
      message: "Run `pnpm dev` first: .env.local needs VITE_CONVEX_URL and VITE_CONVEX_SITE_URL.",
    });
  }

  const convex: ConvexEnv = { VITE_CONVEX_URL: convexUrl, VITE_CONVEX_SITE_URL: convexSiteUrl };

  return convex;
});

function serverEnv(port: number, convex: ConvexEnv): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(port),
    VITE_APP_URL: loopbackUrl(port),
    ...convex,
  };
}

function procFailure(operation: ProcReadError["operation"], pid: number) {
  return failWithErrno(
    ({ errorCode, cause }) =>
      new ProcReadError({
        operation,
        reason: "ReadFailed",
        pid,
        errorCode,
        message: `/proc data for pid ${pid} could not be read (${errorCode ?? "unknown error"}). The benchmark needs Linux with /proc and a running server.`,
        cause,
      }),
  );
}

const readProcFile = Effect.fnUntraced(function* (
  operation: ProcReadError["operation"],
  pid: number,
  file: string,
) {
  const fs = yield* FileSystem.FileSystem;

  return yield* fs
    .readFileString(`/proc/${pid}/${file}`)
    .pipe(Effect.catchTag("PlatformError", procFailure(operation, pid)));
});

/**
 * Sample CPU time and resident memory of process `pid` from `/proc/<pid>/stat`.
 *
 * @returns The sample, or `ProcReadError` when `/proc` cannot be read.
 */
export const readProc = Effect.fn("readProc")(function* (pid: number) {
  const stat = yield* readProcFile("readProc", pid, "stat");
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");

  const sample: Sample = {
    cpuSeconds: (Number(fields[11]) + Number(fields[12])) / CLOCK_TICKS,
    rssBytes: Number(fields[21]) * PAGE_BYTES,
  };

  return sample;
});

const peakRssMb = Effect.fn("peakRssMb")(function* (pid: number) {
  const match = /VmHWM:\s+(\d+) kB/u.exec(yield* readProcFile("peakRssMb", pid, "status"));

  if (!match) {
    return yield* new ProcReadError({
      operation: "peakRssMb",
      reason: "FieldMissing",
      pid,
      errorCode: undefined,
      message: `/proc/${pid}/status has no VmHWM line, so peak memory is unknown. Run the benchmark on Linux.`,
    });
  }

  return (Number(match[1]) * 1024) / MEGABYTE;
});

const peakCgroupMb = Effect.fn("peakCgroupMb")(function* (pid: number) {
  const fs = yield* FileSystem.FileSystem;
  const cgroups = yield* readProcFile("peakCgroupMb", pid, "cgroup");
  const line = cgroups.split("\n").find((entry) => entry.startsWith("0::"));
  const cgroup = line?.slice(3).trim();

  if (!cgroup) return null;

  return yield* fs.readFileString(path.join("/sys/fs/cgroup", cgroup, "memory.peak")).pipe(
    Effect.map((peak) => Math.round(Number(peak) / MEGABYTE)),
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(null)),
    Effect.catchTag("PlatformError", procFailure("peakCgroupMb", pid)),
  );
});

type ContainerLimits = Pick<BenchConfig, "memory" | "cpus">;

type Container = {
  readonly name: string;
  readonly remove: Effect.Effect<string, BenchServerError, ChildProcessSpawner.ChildProcessSpawner>;
};

type Server = {
  readonly url: string;
  readonly child: ChildProcessSpawner.ChildProcessHandle;
  readonly container: Container | undefined;
  readonly output: () => string;
};

const OUTPUT_LIMIT = 4000;

let containers = 0;

function dockerMissing(cause: unknown): BenchServerError {
  return new BenchServerError({
    operation: "docker",
    reason: "DockerMissing",
    message:
      "Docker is not installed. Install it or unset BENCH_IMAGE to benchmark the local build.",
    cause,
  });
}

const docker = Effect.fn("docker")(function* (args: readonly string[]) {
  const dockerFailed = (detail: string, cause?: unknown) =>
    new BenchServerError({
      operation: "docker",
      reason: "DockerFailed",
      message: `docker ${args[0]} failed: ${detail}. Check that the Docker daemon is running.`,
      cause,
    });

  const { code, stdout } = yield* runCommand("docker", args, {
    onStderr: (chunk) => process.stderr.write(chunk),
  }).pipe(
    Effect.catchTag("CommandSpawnError", (cause) =>
      Effect.fail(
        cause.reason === "MissingExecutable"
          ? dockerMissing(cause)
          : dockerFailed(cause.errorCode ?? "it could not be started", cause),
      ),
    ),
  );

  if (code !== 0) return yield* dockerFailed(`Command failed: docker ${args.join(" ")}`);

  return stdout.trim();
});

/** Names a container and removes it when the scope closes, unless `remove` already ran. */
const makeContainer = Effect.fnUntraced(function* () {
  const name = `huia-bench-${process.pid}-${(containers += 1)}`;
  const remove = yield* Effect.cached(docker(["rm", "-f", name]));

  yield* Effect.addFinalizer(() => Effect.ignore(remove));

  const container: Container = { name, remove };

  return container;
});

function dockerRunArgs(container: string, image: string, limits: ContainerLimits): string[] {
  return [
    "run",
    "--name",
    container,
    "--network",
    "host",
    "--memory",
    limits.memory,
    "--cpus",
    limits.cpus,
    ...["PORT", "VITE_APP_URL", "VITE_CONVEX_URL", "VITE_CONVEX_SITE_URL"].flatMap((name) => [
      "--env",
      name,
    ]),
    image,
  ];
}

/**
 * Starts the server under test. Closing the scope stops it and removes its container.
 *
 * @returns The running server, or `BenchServerError` when `bun` or Docker is missing or cannot start.
 */
const startServer = Effect.fn("startServer")(function* (config: BenchConfig, convex: ConvexEnv) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const image = Option.getOrUndefined(config.image);
  const container = image ? yield* makeContainer() : undefined;

  const [command, args] =
    container && image
      ? ["docker", dockerRunArgs(container.name, image, config)]
      : ["bun", [".output/server/index.mjs"]];

  const child = yield* spawner
    .spawn(
      ChildProcess.make(command, args, {
        cwd: ROOT,
        env: serverEnv(config.port, convex),
        detached: false,
        forceKillAfter: FORCE_KILL_AFTER,
        stdin: "ignore",
        stdout: "ignore",
      }),
    )
    .pipe(
      Effect.catchTag(
        "PlatformError",
        failWithErrno(({ errorCode, cause }) =>
          container && errorCode === "ENOENT"
            ? dockerMissing(cause)
            : new BenchServerError({
                operation: "startServer",
                reason: "SpawnFailed",
                message: `${command} could not be started (${errorCode ?? "unknown error"}). Check that it is installed and on PATH, then retry.`,
                cause,
              }),
        ),
      ),
    );

  let output = "";

  yield* child.stderr.pipe(
    Stream.decodeText,
    Stream.runForEach((chunk) =>
      Effect.sync(() => {
        output = `${output}${chunk}`.slice(-OUTPUT_LIMIT);
      }),
    ),
    Effect.forkScoped,
  );

  const server: Server = {
    url: loopbackUrl(config.port),
    child,
    container,
    output: () => output.trim(),
  };

  return server;
});

const serverPid = Effect.fnUntraced(function* ({ child, container }: Server) {
  if (!container) return child.pid;

  return Number(yield* docker(["inspect", "--format", "{{.State.Pid}}", container.name]));
});

const failIfExited = Effect.fnUntraced(function* ({ child, output }: Server) {
  if (yield* Effect.orDie(child.isRunning)) return;

  const status = yield* Effect.orDie(child.exitStatus);

  if (Predicate.isTagged(status, "Exited")) {
    return yield* new BenchServerError({
      operation: "waitFor",
      reason: "Exited",
      message: `The server exited with code ${status.code}.\n${output()}`,
    });
  }
});

const get = Effect.fnUntraced(function* ({ url }: Server, pathname: string) {
  const client = (yield* HttpClient.HttpClient).pipe(HttpClient.withScope);

  return yield* client.get(`${url}${pathname}`);
});

const warm = Effect.fn("warm")(function* (server: Server, pathname: string, count: number) {
  const requestFailed = (cause: Cause.TimeoutError | HttpClientError.HttpClientErrorReason) =>
    Effect.fail(
      new BenchServerError({
        operation: "request",
        reason: "RequestFailed",
        message: `GET ${pathname} on ${server.url} failed while warming up. Check that the server is still running.`,
        cause,
      }),
    );

  const request = get(server, pathname).pipe(
    Effect.flatMap((response) => response.arrayBuffer),
    Effect.scoped,
    Effect.timeout(REQUEST_TIMEOUT),
    Effect.catchTag("TimeoutError", requestFailed),
    Effect.catchReasons("HttpClientError", {
      TransportError: requestFailed,
      DecodeError: requestFailed,
    }),
    Effect.catchTag("HttpClientError", Effect.die),
  );

  yield* Effect.replicateEffect(request, count, { discard: true });
});

const answersOk = Effect.fnUntraced(
  function* (server: Server, pathname: string) {
    const { status } = yield* get(server, pathname);

    return status >= 200 && status < 300;
  },
  Effect.scoped,
  Effect.timeoutOrElse({ duration: REQUEST_TIMEOUT, orElse: () => Effect.succeed(false) }),
  Effect.catchReason("HttpClientError", "TransportError", () => Effect.succeed(false)),
  Effect.catchTag("HttpClientError", Effect.die),
);

/**
 * Poll `pathname` until it answers with a success status.
 *
 * @returns Nothing once it answers, or `BenchServerError` when the server exits or nothing answers within `timeoutMs`.
 */
export const waitFor = Effect.fn("waitFor")(function* (
  server: Server,
  pathname: string,
  timeoutMs: number = START_TIMEOUT_MS,
) {
  yield* answersOk(server, pathname).pipe(
    Effect.tap((ok) => (ok ? Effect.void : failIfExited(server))),
    Effect.repeat({ until: (ok) => ok, schedule: Schedule.spaced("20 millis") }),
    Effect.timeoutOrElse({
      duration: timeoutMs,
      orElse: () =>
        Effect.fail(
          new BenchServerError({
            operation: "waitFor",
            reason: "Timeout",
            message: `Nothing answered on ${server.url} within ${timeoutMs} ms.`,
          }),
        ),
    }),
  );
});

const readyPid = Effect.fnUntraced(function* (server: Server) {
  yield* waitFor(server, "/health");

  return yield* serverPid(server);
});

/** Stops the server, removes its container, and describes how it exited. A failed `kill` means the server had already exited. */
const stopServer = Effect.fn("stopServer")(function* ({ child, container }: Server) {
  yield* Effect.ignore(child.kill());

  const status = yield* Effect.orDie(child.exitStatus);

  const fallback = Match.valueTags(status, {
    Exited: ({ code }) => `exit ${code}`,
    Signaled: ({ signal }) => `exit ${signal}`,
  });

  if (!container) return fallback;

  const inspected = yield* Effect.result(
    docker(["inspect", "--format", "{{.State.OOMKilled}} {{.State.ExitCode}}", container.name]),
  );

  if (Result.isFailure(inspected)) {
    return `${fallback} (container status unavailable: ${inspected.failure.message})`;
  }

  const [oomKilled, exitCode] = inspected.success.split(" ");
  const removed = yield* Effect.result(container.remove);

  const leftover = Result.isFailure(removed)
    ? ` (container not removed: ${removed.failure.message})`
    : "";

  return `exit ${exitCode}${oomKilled === "true" ? ", OOM killed" : ""}${leftover}`;
});

const withServer = Effect.fn("withServer")(function* <A, R>(
  config: BenchConfig,
  convex: ConvexEnv,
  run: (server: Server) => Effect.Effect<A, StepError, R>,
) {
  const server = yield* startServer(config, convex);
  const result = yield* Effect.result(run(server));
  const exit = yield* stopServer(server);

  if (Result.isFailure(result)) {
    return yield* new BenchRunError({
      operation: "benchmark",
      reason: "ServerFailed",
      message: `${result.failure.message} (server ${exit})`,
      cause: result.failure,
    });
  }

  return { value: result.success, exit };
}, Effect.scoped);

const coldStart = Effect.fn("coldStart")(function* (config: BenchConfig, convex: ConvexEnv) {
  const started = yield* Clock.monotonicTimeNanos;

  const { value } = yield* withServer(
    config,
    convex,
    Effect.fnUntraced(function* (server) {
      yield* waitFor(server, "/");

      return Number((yield* Clock.monotonicTimeNanos) - started) / 1e6;
    }),
  );

  return Math.round(value);
});

const idle = Effect.fn("idle")(function* (config: BenchConfig, convex: ConvexEnv) {
  const { value } = yield* withServer(
    config,
    convex,
    Effect.fnUntraced(function* (server) {
      const pid = yield* readyPid(server);

      yield* warm(server, "/", 1);
      yield* Effect.sleep("2 seconds");

      const before = yield* readProc(pid);

      yield* Effect.sleep(config.idleSeconds * 1000);

      const after = yield* readProc(pid);

      return {
        rssMb: Math.round(after.rssBytes / MEGABYTE),
        cpuSeconds: Number((after.cpuSeconds - before.cpuSeconds).toFixed(2)),
      };
    }),
  );

  return value;
});

type K6Result = { requests: number; p95: number; p99: number };

function metricValues(report: JsonValue, name: string): Record<string, number> | undefined {
  const metric = isRecord(report) ? report[name] : undefined;
  const values = isRecord(metric) ? metric.values : undefined;

  if (!isRecord(values)) return undefined;

  return Object.fromEntries(
    Object.entries(values).flatMap(([key, value]) =>
      Predicate.isNumber(value) ? [[key, value]] : [],
    ),
  );
}

function k6Failure(
  reason: K6Error["reason"],
  concurrency: number,
  exitCode: number | null,
  cause?: unknown,
): K6Error {
  const messages = {
    MissingExecutable:
      "k6 is not installed. Install it from https://grafana.com/docs/k6/latest/set-up/install-k6/.",
    SpawnFailed: `k6 could not be started (${errnoCode(cause) ?? "unknown error"}). Check that it is executable and retry.`,
    ThresholdFailed: `k6 reported failed requests at concurrency ${concurrency}. Check the server output and retry.`,
    NonZeroExit: `k6 exited with code ${exitCode} at concurrency ${concurrency}. Check the k6 output above and retry.`,
    KilledBySignal: `k6 was stopped by ${String(cause)} at concurrency ${concurrency}. Check why it was interrupted and retry.`,
    SummaryUnreadable: `k6 left no readable summary at concurrency ${concurrency}. Check the k6 output above and retry.`,
    SummaryInvalid: `k6's summary at concurrency ${concurrency} lacks the expected http_req_duration and http_reqs metrics. Check the k6 version and retry.`,
  } satisfies Record<K6Error["reason"], string>;

  return new K6Error({
    operation: "runK6",
    reason,
    concurrency,
    exitCode,
    message: messages[reason],
    cause,
  });
}

/**
 * Run the k6 load mix at `concurrency` virtual users and read its summary.
 *
 * @returns Request count and latency percentiles, or `K6Error` when k6 is missing, cannot start, fails its thresholds or exits non-zero, or leaves an unreadable or incomplete summary.
 */
export const runK6 = Effect.fn("runK6")(function* (
  config: BenchConfig,
  scriptPath: string,
  concurrency: number,
) {
  const fs = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const summaryPath = path.join(path.dirname(scriptPath), `summary-${concurrency}.json`);

  const args = [
    "run",
    "--quiet",
    "-e",
    `BASE_URL=${loopbackUrl(config.port)}`,
    "-e",
    `CONC=${concurrency}`,
    "-e",
    `DURATION=${config.loadSeconds}s`,
    "-e",
    `EVENT_SLUG=${config.eventSlug}`,
    "-e",
    `SUMMARY_PATH=${summaryPath}`,
    scriptPath,
  ];

  const k6 = yield* spawner
    .spawn(
      ChildProcess.make("k6", args, {
        detached: false,
        forceKillAfter: FORCE_KILL_AFTER,
        stdin: "ignore",
        stdout: "ignore",
        stderr: "inherit",
      }),
    )
    .pipe(
      Effect.catchTag(
        "PlatformError",
        failWithErrno(({ errorCode, cause }) =>
          k6Failure(
            errorCode === "ENOENT" ? "MissingExecutable" : "SpawnFailed",
            concurrency,
            null,
            cause,
          ),
        ),
      ),
    );

  const status = yield* Effect.orDie(k6.exitStatus);

  if (Predicate.isTagged(status, "Signaled")) {
    return yield* k6Failure("KilledBySignal", concurrency, null, status.signal);
  }

  const { code } = status;

  if (code !== 0) {
    const reason = code === K6_THRESHOLDS_FAILED ? "ThresholdFailed" : "NonZeroExit";

    return yield* k6Failure(reason, concurrency, code);
  }

  const summary = yield* fs.readFileString(summaryPath).pipe(
    Effect.catchTag(
      "PlatformError",
      failWithErrno(({ cause }) => k6Failure("SummaryUnreadable", concurrency, 0, cause)),
    ),
  );

  const metrics = parseJson(summary);

  if (Result.isFailure(metrics)) {
    return yield* k6Failure("SummaryInvalid", concurrency, 0, metrics.failure);
  }

  const durations = metricValues(metrics.success, "http_req_duration");
  const requests = metricValues(metrics.success, "http_reqs");

  if (!durations || !requests) return yield* k6Failure("SummaryInvalid", concurrency, 0);

  const result: K6Result = {
    requests: requests.count ?? 0,
    p95: Math.round(durations["p(95)"] ?? 0),
    p99: Math.round(durations["p(99)"] ?? 0),
  };

  return result;
}, Effect.scoped);

/**
 * Runs `load` while sampling the resident memory of `pid` every 200 ms, and returns after the last interval ends.
 *
 * @returns The result of `load` and the samples, the failure of `load`, or `ProcReadError` when only the sampling failed.
 */
const sampleRssDuring = Effect.fn("sampleRssDuring")(function* <A, E, R>(
  pid: number,
  load: Effect.Effect<A, E, R>,
) {
  const samples: number[] = [];
  let finished = false;

  const sampler = yield* readProc(pid).pipe(
    Effect.tap(({ rssBytes }) => Effect.sync(() => samples.push(rssBytes))),
    Effect.andThen(Effect.sleep("200 millis")),
    Effect.repeat({ until: () => finished }),
    Effect.forkScoped,
  );

  const result = yield* load;

  finished = true;
  yield* Fiber.join(sampler);

  return { result, samples };
}, Effect.scoped);

const loadPoint = Effect.fn("loadPoint")(function* (
  config: BenchConfig,
  convex: ConvexEnv,
  scriptPath: string,
  concurrency: number,
) {
  const { value, exit } = yield* withServer(
    config,
    convex,
    Effect.fnUntraced(function* (server) {
      const pid = yield* readyPid(server);

      yield* warm(server, `/events/${config.eventSlug}`, WARM_REQUESTS);

      const before = yield* readProc(pid);

      const { result: k6, samples } = yield* sampleRssDuring(
        pid,
        runK6(config, scriptPath, concurrency),
      );

      const after = yield* readProc(pid);
      const peakRss = yield* peakRssMb(pid);
      const peakCgroup = server.container ? yield* peakCgroupMb(pid) : null;
      const cpuSeconds = after.cpuSeconds - before.cpuSeconds;
      const meanRss = samples.reduce((sum, bytes) => sum + bytes, 0) / samples.length;

      return {
        concurrency,
        requests: k6.requests,
        rps: Math.round(k6.requests / config.loadSeconds),
        p95: k6.p95,
        p99: k6.p99,
        cpuPerRequestMs: Number(((cpuSeconds * 1000) / k6.requests).toFixed(2)),
        meanRssMb: Math.round(meanRss / MEGABYTE),
        peakRssMb: Math.round(peakRss),
        peakCgroupMb: peakCgroup,
      };
    }),
  );

  const point: LoadPoint = { ...value, exit };

  return point;
});

function median(values: readonly number[]): number {
  const sorted = values.toSorted((left, right) => left - right);

  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function printTable(report: Report, idleSeconds: number): void {
  console.log(`\nCold start to first 200 on /: ${report.coldStartMs.join(", ")} ms`);
  console.log(`Median ${median(report.coldStartMs)} ms across ${report.coldStartMs.length} runs.`);
  console.log(
    `\nIdle after ${idleSeconds}s quiet: ${report.idle.rssMb} MB RSS, ${report.idle.cpuSeconds} s CPU.`,
  );
  console.log(
    "\n| concurrency | rps | p95 | p99 | cpu/request | mean RSS | peak RSS | peak cgroup | exit |",
  );
  console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");

  for (const point of report.load) {
    console.log(
      `| ${point.concurrency} | ${point.rps} | ${point.p95} ms | ${point.p99} ms | ${point.cpuPerRequestMs} ms | ${point.meanRssMb} MB | ${point.peakRssMb} MB | ${point.peakCgroupMb === null ? "-" : `${point.peakCgroupMb} MB`} | ${point.exit} |`,
    );
  }
}

/**
 * Writes the k6 script to a temporary directory that is removed when the scope closes.
 *
 * @returns The script's path, or `BenchSetupError` when the directory or script cannot be written.
 */
const writeK6Script = Effect.fn("writeK6Script")(
  function* () {
    const fs = yield* FileSystem.FileSystem;

    const scriptPath = path.join(
      yield* fs.makeTempDirectoryScoped({ prefix: "huia-bench-" }),
      "mix.js",
    );

    yield* fs.writeFileString(scriptPath, K6_SCRIPT);

    return scriptPath;
  },
  Effect.catchTag(
    "PlatformError",
    failWithErrno(
      ({ errorCode, cause }) =>
        new BenchSetupError({
          operation: "writeK6Script",
          reason: "WorkDirFailed",
          message: `The k6 script could not be written to a temporary directory (${errorCode ?? "unknown error"}). Check free disk space and TMPDIR.`,
          cause,
        }),
    ),
  ),
);

const benchServer = Command.make(
  "bench-server",
  {},
  Effect.fn(function* () {
    const config = yield* readBenchConfig;
    const convex = yield* localEnv();
    const scriptPath = yield* writeK6Script();

    const report: Report = {
      coldStartMs: yield* Effect.replicateEffect(coldStart(config, convex), config.coldRuns),
      idle: yield* idle(config, convex),
      load: yield* Effect.forEach(config.concurrencies, (concurrency) =>
        loadPoint(config, convex, scriptPath, concurrency),
      ),
    };

    printTable(report, config.idleSeconds);
    yield* Console.log(`\n${JSON.stringify(report)}`);
  }, Effect.scoped),
).pipe(
  Command.withDescription(
    "Benchmark the built server's cold start, idle use and load. Needs Linux and k6. BENCH_* environment variables configure it.",
  ),
);

if (import.meta.main) {
  runScript(
    runCommandLine(benchServer).pipe(
      Effect.catchTags({
        BenchSetupError: exitWith(1),
        BenchServerError: exitWith(1),
        BenchRunError: exitWith(1),
      }),
      Effect.provide(FetchHttpClient.layer),
    ),
  );
}
