/// <reference types="node" />
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseEnv } from "node:util";
import { exitOnError } from "./lib/cli.ts";
import { ENV_LOCAL, ROOT } from "./lib/convex.ts";
import { Result } from "effect";
import { parseJson, type JsonValue } from "../shared/json.ts";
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

const CLOCK_TICKS = 100;
const PAGE_BYTES = 4096;
const MEGABYTE = 1024 * 1024;

type Sample = { cpuSeconds: number; rssBytes: number };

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

type ConvexEnv = { VITE_CONVEX_URL: string; VITE_CONVEX_SITE_URL: string };

function localEnv(): ConvexEnv {
  const fromFile = existsSync(ENV_LOCAL) ? parseEnv(readFileSync(ENV_LOCAL, "utf8")) : {};
  const convexUrl = process.env.VITE_CONVEX_URL ?? fromFile.VITE_CONVEX_URL;
  const convexSiteUrl = process.env.VITE_CONVEX_SITE_URL ?? fromFile.VITE_CONVEX_SITE_URL;

  if (!convexUrl || !convexSiteUrl) {
    throw new Error(
      "Run `pnpm dev` first: .env.local needs VITE_CONVEX_URL and VITE_CONVEX_SITE_URL.",
    );
  }

  return { VITE_CONVEX_URL: convexUrl, VITE_CONVEX_SITE_URL: convexSiteUrl } satisfies ConvexEnv;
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

function readProc(pid: number): Sample {
  const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");

  return {
    cpuSeconds: (Number(fields[11]) + Number(fields[12])) / CLOCK_TICKS,
    rssBytes: Number(fields[21]) * PAGE_BYTES,
  };
}

function peakRssMb(pid: number): number {
  const status = readFileSync(`/proc/${pid}/status`, "utf8");
  const match = /VmHWM:\s+(\d+) kB/u.exec(status);

  if (!match) throw new Error("Could not read VmHWM from /proc.");

  return (Number(match[1]) * 1024) / MEGABYTE;
}

function peakCgroupMb(pid: number): number | null {
  try {
    const line = readFileSync(`/proc/${pid}/cgroup`, "utf8")
      .split("\n")
      .find((entry) => entry.startsWith("0::"));

    const cgroup = line?.slice(3).trim();

    if (!cgroup) return null;

    const peak = readFileSync(path.join("/sys/fs/cgroup", cgroup, "memory.peak"), "utf8");

    return Math.round(Number(peak) / MEGABYTE);
  } catch {
    return null;
  }
}

type Server = { child: ChildProcess; container: string | undefined; output: () => string };

const OUTPUT_LIMIT = 4000;

let containers = 0;

function docker(args: readonly string[]): string {
  return execFileSync("docker", args, { encoding: "utf8" }).trim();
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

function serverPid(server: Server): number {
  if (!server.container) return server.child.pid ?? 0;

  return Number(docker(["inspect", "--format", "{{.State.Pid}}", server.container]));
}

function exitedMessage(server: Server): string | undefined {
  if (server.child.exitCode === null) return undefined;

  return `The server exited with code ${server.child.exitCode}.
${server.output()}`;
}

function get(pathname: string): Promise<Response> {
  return fetch(`${APP_URL}${pathname}`, { signal: AbortSignal.timeout(2000) });
}

async function waitFor(
  check: () => Promise<boolean>,
  failed: () => string | undefined,
  timeoutMs = 30_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      if (await check()) return;
    } catch {}

    const failure = failed();

    if (failure !== undefined) throw new Error(failure);

    await sleep(20);
  }

  throw new Error(`Nothing answered on ${APP_URL} within ${timeoutMs} ms.`);
}

async function stopServer(server: Server): Promise<string> {
  server.child.kill("SIGTERM");
  await new Promise<void>((resolve) => {
    if (server.child.exitCode === null) server.child.once("exit", () => resolve());
    else resolve();
  });

  if (!server.container) return `exit ${server.child.exitCode ?? server.child.signalCode}`;

  try {
    const [oomKilled, exitCode] = docker([
      "inspect",
      "--format",
      "{{.State.OOMKilled}} {{.State.ExitCode}}",
      server.container,
    ]).split(" ");

    docker(["rm", "-f", server.container]);

    return `exit ${exitCode}${oomKilled === "true" ? ", OOM killed" : ""}`;
  } catch {
    return `exit ${server.child.exitCode ?? server.child.signalCode}`;
  }
}

async function rethrowWithExit(server: Server, cause: unknown): Promise<never> {
  const exit = await stopServer(server);
  const message = cause instanceof Error ? cause.message : String(cause);

  throw new Error(`${message} (server ${exit})`, { cause });
}

async function coldStarts(convex: ConvexEnv): Promise<number[]> {
  const times: number[] = [];

  for (let run = 0; run < COLD_RUNS; run += 1) {
    const started = process.hrtime.bigint();
    const server = startServer(convex);

    try {
      await waitFor(
        async () => (await get("/")).ok,
        () => exitedMessage(server),
      );
      times.push(Number(process.hrtime.bigint() - started) / 1e6);
    } catch (cause) {
      return await rethrowWithExit(server, cause);
    }

    await stopServer(server);
  }

  return times.map((time) => Math.round(time));
}

async function idle(convex: ConvexEnv): Promise<Report["idle"]> {
  const server = startServer(convex);

  try {
    await waitFor(
      async () => (await get("/health")).ok,
      () => exitedMessage(server),
    );
    const pid = serverPid(server);
    await get("/").then((response) => response.arrayBuffer());
    await sleep(2000);

    const before = readProc(pid);
    await sleep(IDLE_SECONDS * 1000);
    const after = readProc(pid);
    await stopServer(server);

    return {
      rssMb: Math.round(after.rssBytes / MEGABYTE),
      cpuSeconds: Number((after.cpuSeconds - before.cpuSeconds).toFixed(2)),
    };
  } catch (cause) {
    return await rethrowWithExit(server, cause);
  }
}

type K6Result = { requests: number; p95: number; p99: number };

function metricValues(report: JsonValue, name: string): Record<string, number> {
  const metric = isRecord(report) ? report[name] : undefined;
  const values = isRecord(metric) ? metric.values : undefined;

  if (!isRecord(values)) throw new Error(`k6 did not report ${name} values.`);

  return Object.fromEntries(
    Object.entries(values).flatMap(([key, value]) => (isNumber(value) ? [[key, value]] : [])),
  );
}

async function runK6(scriptPath: string, concurrency: number): Promise<K6Result> {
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

  const exitCode = await new Promise<number | null>((resolve) => {
    const k6 = spawn("k6", args, { stdio: ["ignore", "ignore", "inherit"] });

    k6.on("error", () => resolve(null));
    k6.on("exit", resolve);
  });

  if (exitCode !== 0) {
    throw new Error(
      "k6 failed. Install it from https://grafana.com/docs/k6/latest/set-up/install-k6/.",
    );
  }

  const metrics = Result.getOrThrow(parseJson(readFileSync(summaryPath, "utf8")));
  const durations = metricValues(metrics, "http_req_duration");
  const requests = metricValues(metrics, "http_reqs").count ?? 0;

  return {
    requests,
    p95: Math.round(durations["p(95)"] ?? 0),
    p99: Math.round(durations["p(99)"] ?? 0),
  };
}

async function loadPoint(
  convex: ConvexEnv,
  scriptPath: string,
  concurrency: number,
): Promise<LoadPoint> {
  const server = startServer(convex);

  try {
    await waitFor(
      async () => (await get("/health")).ok,
      () => exitedMessage(server),
    );
    const pid = serverPid(server);
    await get(`/events/${EVENT_SLUG}`).then((response) => response.arrayBuffer());

    for (let warm = 0; warm < 20; warm += 1) {
      await get(`/events/${EVENT_SLUG}`).then((response) => response.arrayBuffer());
    }

    const before = readProc(pid);
    const samples: number[] = [];
    const sampling = { finished: false };

    const sampler = (async () => {
      while (!sampling.finished) {
        samples.push(readProc(pid).rssBytes);
        await sleep(200);
      }
    })();

    let k6: K6Result;

    try {
      k6 = await runK6(scriptPath, concurrency);
    } catch (cause) {
      sampling.finished = true;
      await sampler.catch(() => {});
      throw cause;
    }

    sampling.finished = true;
    await sampler;

    const { requests, p95, p99 } = k6;
    const after = readProc(pid);
    const cpuSeconds = after.cpuSeconds - before.cpuSeconds;
    const meanRss = samples.reduce((sum, bytes) => sum + bytes, 0) / samples.length;

    const measured = {
      concurrency,
      requests,
      rps: Math.round(requests / LOAD_SECONDS),
      p95,
      p99,
      cpuPerRequestMs: Number(((cpuSeconds * 1000) / requests).toFixed(2)),
      meanRssMb: Math.round(meanRss / MEGABYTE),
      peakRssMb: Math.round(peakRssMb(pid)),
      peakCgroupMb: server.container ? peakCgroupMb(pid) : null,
    };

    return { ...measured, exit: await stopServer(server) };
  } catch (cause) {
    return await rethrowWithExit(server, cause);
  }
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

async function main() {
  const convex = localEnv();
  const workDir = mkdtempSync(path.join(tmpdir(), "huia-bench-"));
  const scriptPath = path.join(workDir, "mix.js");

  writeFileSync(scriptPath, K6_SCRIPT);

  const report: Report = {
    coldStartMs: await coldStarts(convex),
    idle: await idle(convex),
    load: [],
  };

  for (const concurrency of CONCURRENCIES) {
    report.load.push(await loadPoint(convex, scriptPath, concurrency));
  }

  printTable(report);
  console.log(`\n${JSON.stringify(report)}`);
}

main().catch(exitOnError);
