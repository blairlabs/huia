/// <reference types="node" />
import { execFileSync, spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseEnv } from "node:util";
import { Data, Result } from "effect";
import { parseJson } from "../shared/json.ts";
import type { JsonValue } from "../shared/json.ts";
import { ENV_LOCAL, ROOT } from "./lib/convex.ts";
import { errnoCode } from "./lib/errno.ts";
import { isNetworkFailure } from "./lib/fetchFailure.ts";
import { isNumber, isRecord } from "./lib/json.ts";

const PORT = Number(process.env.BENCH_PORT ?? 3111);
const APP_URL = `http://127.0.0.1:${PORT}`;
const CONCURRENCIES = (process.env.BENCH_CONCURRENCIES ?? "1,10,50").split(",").map(Number);
const LOAD_SECONDS = Number(process.env.BENCH_LOAD_SECONDS ?? 20);
const IDLE_SECONDS = Number(process.env.BENCH_IDLE_SECONDS ?? 60);
const COLD_RUNS = Number(process.env.BENCH_COLD_RUNS ?? 5);
const EVENT_SLUG = process.env.BENCH_EVENT_SLUG ?? "wrenfield-tech-night";
const IMAGE = process.env.BENCH_IMAGE;

const CONTAINER_LIMITS = [
  "--memory",
  process.env.BENCH_MEMORY ?? "512m",
  "--cpus",
  process.env.BENCH_CPUS ?? "1",
];

const K6_THRESHOLDS_FAILED = 99;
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

/** Failure returned when the benchmark cannot read its Convex URLs or create its work directory. */
export class BenchSetupError extends Data.TaggedError("BenchSetupError")<{
  readonly operation: "localEnv" | "writeK6Script";
  readonly reason: "ConvexUrlsMissing" | "EnvLocalUnreadable" | "WorkDirFailed";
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
  readonly operation: "docker" | "waitFor" | "request";
  readonly reason: "DockerMissing" | "DockerFailed" | "Exited" | "Timeout" | "RequestFailed";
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
 * Read the Convex URLs the server needs from `env`, falling back to `envFile`.
 *
 * @returns The URLs, or `BenchSetupError` when `envFile` cannot be read or either URL is missing.
 */
export function localEnv(
  envFile = ENV_LOCAL,
  env: NodeJS.ProcessEnv = process.env,
): Result.Result<ConvexEnv, BenchSetupError> {
  let fromFile: Record<string, string | undefined> = {};

  if (existsSync(envFile)) {
    try {
      fromFile = parseEnv(readFileSync(envFile, "utf8"));
    } catch (cause) {
      return Result.fail(
        new BenchSetupError({
          operation: "localEnv",
          reason: "EnvLocalUnreadable",
          message: `${envFile} could not be read (${errnoCode(cause) ?? "unknown error"}). Fix its permissions and retry.`,
          cause,
        }),
      );
    }
  }

  const convexUrl = env.VITE_CONVEX_URL ?? fromFile.VITE_CONVEX_URL;
  const convexSiteUrl = env.VITE_CONVEX_SITE_URL ?? fromFile.VITE_CONVEX_SITE_URL;

  if (!convexUrl || !convexSiteUrl) {
    return Result.fail(
      new BenchSetupError({
        operation: "localEnv",
        reason: "ConvexUrlsMissing",
        message: "Run `pnpm dev` first: .env.local needs VITE_CONVEX_URL and VITE_CONVEX_SITE_URL.",
      }),
    );
  }

  return Result.succeed({ VITE_CONVEX_URL: convexUrl, VITE_CONVEX_SITE_URL: convexSiteUrl });
}

function serverEnv(convex: ConvexEnv): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(PORT),
    VITE_APP_URL: APP_URL,
    ...convex,
  };
}

function procFailure(
  operation: ProcReadError["operation"],
  pid: number,
  cause: unknown,
): ProcReadError {
  const errorCode = errnoCode(cause);

  return new ProcReadError({
    operation,
    reason: "ReadFailed",
    pid,
    errorCode,
    message: `/proc data for pid ${pid} could not be read (${errorCode ?? "unknown error"}). The benchmark needs Linux with /proc and a running server.`,
    cause,
  });
}

function readProcFile(
  operation: ProcReadError["operation"],
  pid: number,
  file: string,
): Result.Result<string, ProcReadError> {
  try {
    return Result.succeed(readFileSync(`/proc/${pid}/${file}`, "utf8"));
  } catch (cause) {
    return Result.fail(procFailure(operation, pid, cause));
  }
}

/**
 * Sample CPU time and resident memory of process `pid` from `/proc/<pid>/stat`.
 *
 * @returns The sample, or `ProcReadError` when `/proc` cannot be read.
 */
export function readProc(pid: number): Result.Result<Sample, ProcReadError> {
  return Result.map(readProcFile("readProc", pid, "stat"), (stat) => {
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");

    return {
      cpuSeconds: (Number(fields[11]) + Number(fields[12])) / CLOCK_TICKS,
      rssBytes: Number(fields[21]) * PAGE_BYTES,
    };
  });
}

function peakRssMb(pid: number): Result.Result<number, ProcReadError> {
  const status = readProcFile("peakRssMb", pid, "status");

  if (Result.isFailure(status)) return Result.fail(status.failure);
  const match = /VmHWM:\s+(\d+) kB/u.exec(status.success);

  if (!match) {
    return Result.fail(
      new ProcReadError({
        operation: "peakRssMb",
        reason: "FieldMissing",
        pid,
        errorCode: undefined,
        message: `/proc/${pid}/status has no VmHWM line, so peak memory is unknown. Run the benchmark on Linux.`,
      }),
    );
  }

  return Result.succeed((Number(match[1]) * 1024) / MEGABYTE);
}

function peakCgroupMb(pid: number): Result.Result<number | null, ProcReadError> {
  const cgroups = readProcFile("peakCgroupMb", pid, "cgroup");

  if (Result.isFailure(cgroups)) return Result.fail(cgroups.failure);
  const line = cgroups.success.split("\n").find((entry) => entry.startsWith("0::"));
  const cgroup = line?.slice(3).trim();

  if (!cgroup) return Result.succeed(null);

  try {
    const peak = readFileSync(path.join("/sys/fs/cgroup", cgroup, "memory.peak"), "utf8");

    return Result.succeed(Math.round(Number(peak) / MEGABYTE));
  } catch (cause) {
    return errnoCode(cause) === "ENOENT"
      ? Result.succeed(null)
      : Result.fail(procFailure("peakCgroupMb", pid, cause));
  }
}

type Server = { child: ChildProcess; container: string | undefined; output: () => string };

const OUTPUT_LIMIT = 4000;

let containers = 0;

function docker(args: readonly string[]): Result.Result<string, BenchServerError> {
  try {
    return Result.succeed(execFileSync("docker", args, { encoding: "utf8" }).trim());
  } catch (cause) {
    const missing = errnoCode(cause) === "ENOENT";

    return Result.fail(
      new BenchServerError({
        operation: "docker",
        reason: missing ? "DockerMissing" : "DockerFailed",
        message: missing
          ? "Docker is not installed. Install it or unset BENCH_IMAGE to benchmark the local build."
          : `docker ${args[0]} failed${cause instanceof Error ? `: ${cause.message.split("\n")[0]}` : ""}. Check that the Docker daemon is running.`,
        cause,
      }),
    );
  }
}

function dockerRunArgs(container: string, image: string): string[] {
  return [
    "run",
    "--name",
    container,
    "--network",
    "host",
    ...CONTAINER_LIMITS,
    ...["PORT", "VITE_APP_URL", "VITE_CONVEX_URL", "VITE_CONVEX_SITE_URL"].flatMap((name) => [
      "--env",
      name,
    ]),
    image,
  ];
}

function startServer(convex: ConvexEnv): Server {
  const container = IMAGE ? `huia-bench-${process.pid}-${(containers += 1)}` : undefined;

  const [command, args] =
    container && IMAGE
      ? ["docker", dockerRunArgs(container, IMAGE)]
      : ["bun", [".output/server/index.mjs"]];

  const child = spawn(command, args, {
    cwd: ROOT,
    env: serverEnv(convex),
    stdio: ["ignore", "ignore", "pipe"],
  });

  let output = "";

  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (chunk: string) => {
    output = `${output}${chunk}`.slice(-OUTPUT_LIMIT);
  });

  return { child, container, output: () => output.trim() };
}

function serverPid(server: Server): Result.Result<number, BenchServerError> {
  if (!server.container) return Result.succeed(server.child.pid ?? 0);

  return Result.map(docker(["inspect", "--format", "{{.State.Pid}}", server.container]), Number);
}

function exitedMessage(server: Server): string | undefined {
  if (server.child.exitCode === null) return undefined;

  return `The server exited with code ${server.child.exitCode}.
${server.output()}`;
}

function get(pathname: string): Promise<Response> {
  return fetch(`${APP_URL}${pathname}`, { signal: AbortSignal.timeout(2000) });
}

async function warm(pathname: string, count = 1): Promise<Result.Result<void, BenchServerError>> {
  for (let request = 0; request < count; request += 1) {
    try {
      await get(pathname).then((response) => response.arrayBuffer());
    } catch (cause) {
      if (!isNetworkFailure(cause)) throw cause;

      return Result.fail(
        new BenchServerError({
          operation: "request",
          reason: "RequestFailed",
          message: `GET ${pathname} on ${APP_URL} failed while warming up. Check that the server is still running.`,
          cause,
        }),
      );
    }
  }

  return Result.succeed(undefined);
}

/**
 * Poll `pathname` until it answers with a success status.
 *
 * @returns `undefined` once it answers, or `BenchServerError` when the server exits or nothing answers within `timeoutMs`.
 */
export async function waitFor(
  server: Server,
  pathname: string,
  timeoutMs = 30_000,
): Promise<Result.Result<void, BenchServerError>> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      if ((await get(pathname)).ok) return Result.succeed(undefined);
    } catch (cause) {
      if (!isNetworkFailure(cause)) throw cause;
    }

    const failure = exitedMessage(server);

    if (failure !== undefined) {
      return Result.fail(
        new BenchServerError({ operation: "waitFor", reason: "Exited", message: failure }),
      );
    }

    await sleep(20);
  }

  return Result.fail(
    new BenchServerError({
      operation: "waitFor",
      reason: "Timeout",
      message: `Nothing answered on ${APP_URL} within ${timeoutMs} ms.`,
    }),
  );
}

async function readyPid(server: Server): Promise<Result.Result<number, BenchServerError>> {
  const ready = await waitFor(server, "/health");

  if (Result.isFailure(ready)) return Result.fail(ready.failure);

  return serverPid(server);
}

async function stopServer(server: Server): Promise<string> {
  server.child.kill("SIGTERM");
  await new Promise<void>((resolve) => {
    if (server.child.exitCode === null) server.child.once("exit", () => resolve());
    else resolve();
  });

  const fallback = `exit ${server.child.exitCode ?? server.child.signalCode}`;

  if (!server.container) return fallback;

  const inspected = docker([
    "inspect",
    "--format",
    "{{.State.OOMKilled}} {{.State.ExitCode}}",
    server.container,
  ]);

  if (Result.isFailure(inspected)) {
    return `${fallback} (container status unavailable: ${inspected.failure.message})`;
  }

  const [oomKilled, exitCode] = inspected.success.split(" ");
  const removed = docker(["rm", "-f", server.container]);

  const leftover = Result.isFailure(removed)
    ? ` (container not removed: ${removed.failure.message})`
    : "";

  return `exit ${exitCode}${oomKilled === "true" ? ", OOM killed" : ""}${leftover}`;
}

async function withServer<A>(
  convex: ConvexEnv,
  run: (server: Server) => Promise<Result.Result<A, StepError>>,
): Promise<Result.Result<{ value: A; exit: string }, BenchRunError>> {
  const server = startServer(convex);
  let result: Result.Result<A, StepError>;

  try {
    result = await run(server);
  } catch (defect) {
    await stopServer(server);
    throw defect;
  }

  const exit = await stopServer(server);

  if (Result.isFailure(result)) {
    return Result.fail(
      new BenchRunError({
        operation: "benchmark",
        reason: "ServerFailed",
        message: `${result.failure.message} (server ${exit})`,
        cause: result.failure,
      }),
    );
  }

  return Result.succeed({ value: result.success, exit });
}

async function coldStarts(convex: ConvexEnv): Promise<Result.Result<number[], BenchRunError>> {
  const times: number[] = [];

  for (let run = 0; run < COLD_RUNS; run += 1) {
    const started = process.hrtime.bigint();

    const measured = await withServer(convex, async (server) => {
      const ready = await waitFor(server, "/");

      if (Result.isFailure(ready)) return Result.fail(ready.failure);

      return Result.succeed(Number(process.hrtime.bigint() - started) / 1e6);
    });

    if (Result.isFailure(measured)) return Result.fail(measured.failure);
    times.push(measured.success.value);
  }

  return Result.succeed(times.map((time) => Math.round(time)));
}

async function idle(convex: ConvexEnv): Promise<Result.Result<Report["idle"], BenchRunError>> {
  const measured = await withServer(convex, async (server) => {
    const pid = await readyPid(server);

    if (Result.isFailure(pid)) return Result.fail(pid.failure);
    const warmed = await warm("/");

    if (Result.isFailure(warmed)) return Result.fail(warmed.failure);
    await sleep(2000);

    const before = readProc(pid.success);

    if (Result.isFailure(before)) return Result.fail(before.failure);
    await sleep(IDLE_SECONDS * 1000);

    const after = readProc(pid.success);

    if (Result.isFailure(after)) return Result.fail(after.failure);

    return Result.succeed({
      rssMb: Math.round(after.success.rssBytes / MEGABYTE),
      cpuSeconds: Number((after.success.cpuSeconds - before.success.cpuSeconds).toFixed(2)),
    });
  });

  return Result.map(measured, ({ value }) => value);
}

type K6Result = { requests: number; p95: number; p99: number };

function metricValues(report: JsonValue, name: string): Record<string, number> | undefined {
  const metric = isRecord(report) ? report[name] : undefined;
  const values = isRecord(metric) ? metric.values : undefined;

  if (!isRecord(values)) return undefined;

  return Object.fromEntries(
    Object.entries(values).flatMap(([key, value]) => (isNumber(value) ? [[key, value]] : [])),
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
export async function runK6(
  scriptPath: string,
  concurrency: number,
): Promise<Result.Result<K6Result, K6Error>> {
  const summaryPath = path.join(path.dirname(scriptPath), `summary-${concurrency}.json`);

  const args = [
    "run",
    "--quiet",
    "-e",
    `BASE_URL=${APP_URL}`,
    "-e",
    `CONC=${concurrency}`,
    "-e",
    `DURATION=${LOAD_SECONDS}s`,
    "-e",
    `EVENT_SLUG=${EVENT_SLUG}`,
    "-e",
    `SUMMARY_PATH=${summaryPath}`,
    scriptPath,
  ];

  const outcome = await new Promise<
    Result.Result<{ code: number | null; signal: NodeJS.Signals | null }, NodeJS.ErrnoException>
  >((resolve) => {
    const k6 = spawn("k6", args, { stdio: ["ignore", "ignore", "inherit"] });

    k6.on("error", (cause: NodeJS.ErrnoException) => resolve(Result.fail(cause)));
    k6.on("exit", (code, signal) => resolve(Result.succeed({ code, signal })));
  });

  if (Result.isFailure(outcome)) {
    const reason = errnoCode(outcome.failure) === "ENOENT" ? "MissingExecutable" : "SpawnFailed";

    return Result.fail(k6Failure(reason, concurrency, null, outcome.failure));
  }

  const { code, signal } = outcome.success;

  if (signal !== null) return Result.fail(k6Failure("KilledBySignal", concurrency, null, signal));

  if (code !== 0) {
    const reason = code === K6_THRESHOLDS_FAILED ? "ThresholdFailed" : "NonZeroExit";

    return Result.fail(k6Failure(reason, concurrency, code));
  }

  let summary: string;

  try {
    summary = readFileSync(summaryPath, "utf8");
  } catch (cause) {
    return Result.fail(k6Failure("SummaryUnreadable", concurrency, 0, cause));
  }

  const metrics = parseJson(summary);

  if (Result.isFailure(metrics)) {
    return Result.fail(k6Failure("SummaryInvalid", concurrency, 0, metrics.failure));
  }

  const durations = metricValues(metrics.success, "http_req_duration");
  const requests = metricValues(metrics.success, "http_reqs");

  if (!durations || !requests) return Result.fail(k6Failure("SummaryInvalid", concurrency, 0));

  return Result.succeed({
    requests: requests.count ?? 0,
    p95: Math.round(durations["p(95)"] ?? 0),
    p99: Math.round(durations["p(99)"] ?? 0),
  });
}

async function loadPoint(
  convex: ConvexEnv,
  scriptPath: string,
  concurrency: number,
): Promise<Result.Result<LoadPoint, BenchRunError>> {
  const measured = await withServer(convex, async (server) => {
    const pid = await readyPid(server);

    if (Result.isFailure(pid)) return Result.fail(pid.failure);
    const warmed = await warm(`/events/${EVENT_SLUG}`, WARM_REQUESTS);

    if (Result.isFailure(warmed)) return Result.fail(warmed.failure);
    const before = readProc(pid.success);

    if (Result.isFailure(before)) return Result.fail(before.failure);
    const samples: number[] = [];
    const sampling = { finished: false };

    const sampler = (async (): Promise<Result.Result<void, ProcReadError>> => {
      while (!sampling.finished) {
        const sample = readProc(pid.success);

        if (Result.isFailure(sample)) return Result.fail(sample.failure);
        samples.push(sample.success.rssBytes);
        await sleep(200);
      }

      return Result.succeed(undefined);
    })();

    let k6: Result.Result<K6Result, K6Error>;

    try {
      k6 = await runK6(scriptPath, concurrency);
    } finally {
      sampling.finished = true;
    }

    const sampled = await sampler;

    if (Result.isFailure(k6)) return Result.fail(k6.failure);

    if (Result.isFailure(sampled)) return Result.fail(sampled.failure);

    return Result.gen(function* () {
      const after = yield* readProc(pid.success);
      const peakRss = yield* peakRssMb(pid.success);
      const peakCgroup = server.container ? yield* peakCgroupMb(pid.success) : null;
      const cpuSeconds = after.cpuSeconds - before.success.cpuSeconds;
      const meanRss = samples.reduce((sum, bytes) => sum + bytes, 0) / samples.length;

      return {
        concurrency,
        requests: k6.success.requests,
        rps: Math.round(k6.success.requests / LOAD_SECONDS),
        p95: k6.success.p95,
        p99: k6.success.p99,
        cpuPerRequestMs: Number(((cpuSeconds * 1000) / k6.success.requests).toFixed(2)),
        meanRssMb: Math.round(meanRss / MEGABYTE),
        peakRssMb: Math.round(peakRss),
        peakCgroupMb: peakCgroup,
      };
    });
  });

  return Result.map(measured, ({ value, exit }) => ({ ...value, exit }));
}

function median(values: readonly number[]): number {
  const sorted = values.toSorted((left, right) => left - right);

  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function printTable(report: Report): void {
  console.log(`\nCold start to first 200 on /: ${report.coldStartMs.join(", ")} ms`);
  console.log(`Median ${median(report.coldStartMs)} ms across ${report.coldStartMs.length} runs.`);
  console.log(
    `\nIdle after ${IDLE_SECONDS}s quiet: ${report.idle.rssMb} MB RSS, ${report.idle.cpuSeconds} s CPU.`,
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

function writeK6Script(): Result.Result<string, BenchSetupError> {
  try {
    const scriptPath = path.join(mkdtempSync(path.join(tmpdir(), "huia-bench-")), "mix.js");

    writeFileSync(scriptPath, K6_SCRIPT);

    return Result.succeed(scriptPath);
  } catch (cause) {
    return Result.fail(
      new BenchSetupError({
        operation: "writeK6Script",
        reason: "WorkDirFailed",
        message: `The k6 script could not be written to a temporary directory (${errnoCode(cause) ?? "unknown error"}). Check free disk space and TMPDIR.`,
        cause,
      }),
    );
  }
}

function reportFailure(error: { readonly message: string }): number {
  console.error(error.message);

  return 1;
}

async function main(): Promise<number> {
  const convex = localEnv();

  if (Result.isFailure(convex)) return reportFailure(convex.failure);
  const scriptPath = writeK6Script();

  if (Result.isFailure(scriptPath)) return reportFailure(scriptPath.failure);
  const coldStartMs = await coldStarts(convex.success);

  if (Result.isFailure(coldStartMs)) return reportFailure(coldStartMs.failure);
  const idleResult = await idle(convex.success);

  if (Result.isFailure(idleResult)) return reportFailure(idleResult.failure);
  const report: Report = { coldStartMs: coldStartMs.success, idle: idleResult.success, load: [] };

  for (const concurrency of CONCURRENCIES) {
    const point = await loadPoint(convex.success, scriptPath.success, concurrency);

    if (Result.isFailure(point)) return reportFailure(point.failure);
    report.load.push(point.success);
  }

  printTable(report);
  console.log(`\n${JSON.stringify(report)}`);

  return 0;
}

if (import.meta.main) {
  process.exitCode = await main();
}
