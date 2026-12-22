import { spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { ConfigProvider, Effect, Layer, Option, Predicate } from "effect";
import type { Scope } from "effect";
import { FetchHttpClient } from "effect/http";
import type { HttpClient } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { afterEach, expect, test, vi } from "vite-plus/test";
import {
  BenchServerError,
  BenchSetupError,
  K6Error,
  ProcReadError,
  localEnv,
  readBenchConfig,
  readProc,
  runK6,
  waitFor,
} from "./bench-server.ts";

const servers: Server[] = [];

function listen(port: number): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer((_req, res) => res.writeHead(200).end("ok"));
    servers.push(server);
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      resolve(Predicate.isObject(address) && Predicate.isNumber(address.port) ? address.port : 0);
    });
  });
}

const port = await listen(0);

servers.pop()?.close();

afterEach(() => {
  vi.unstubAllEnvs();

  for (const server of servers.splice(0)) server.close();
});

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), "bench-test-"));
}

type Services = NodeServices.NodeServices | HttpClient.HttpClient | Scope.Scope;

function run<A, E>(program: Effect.Effect<A, E, Services>): Promise<A> {
  return Effect.runPromise(
    program.pipe(
      Effect.scoped,
      Effect.provide(Layer.merge(NodeServices.layer, FetchHttpClient.layer)),
    ),
  );
}

function runFailure<A, E>(program: Effect.Effect<A, E, Services>): Promise<E> {
  return run(Effect.flip(program));
}

function withEnv<A, E, R>(program: Effect.Effect<A, E, R>, env: Record<string, string>) {
  return Effect.provideService(
    program,
    ConfigProvider.ConfigProvider,
    ConfigProvider.fromEnv({ env }),
  );
}

const config = await run(withEnv(readBenchConfig, {}));

const DEFAULTS = {
  port: 3111,
  concurrencies: [1, 10, 50],
  loadSeconds: 20,
  idleSeconds: 60,
  coldRuns: 5,
  eventSlug: "wrenfield-tech-night",
  image: Option.none(),
  memory: "512m",
  cpus: "1",
};

test("the benchmark runs with its defaults when no variable is set", () => {
  expect(config).toEqual(DEFAULTS);
});

test("an empty variable means the default", async () => {
  const env = {
    BENCH_PORT: "",
    BENCH_CONCURRENCIES: "",
    BENCH_LOAD_SECONDS: "",
    BENCH_IDLE_SECONDS: "",
    BENCH_COLD_RUNS: "",
    BENCH_EVENT_SLUG: "",
    BENCH_IMAGE: "",
    BENCH_MEMORY: "",
    BENCH_CPUS: "",
  };

  expect(await run(withEnv(readBenchConfig, env))).toEqual(DEFAULTS);
});

test("each BENCH_ variable sets its own setting", async () => {
  const env = {
    BENCH_PORT: "4000",
    BENCH_CONCURRENCIES: "2, 20",
    BENCH_LOAD_SECONDS: "5",
    BENCH_IDLE_SECONDS: "0.5",
    BENCH_COLD_RUNS: "7",
    BENCH_EVENT_SLUG: "gala",
    BENCH_IMAGE: "huia:test",
    BENCH_MEMORY: "1g",
    BENCH_CPUS: "0.5",
  };

  expect(await run(withEnv(readBenchConfig, env))).toEqual({
    port: 4000,
    concurrencies: [2, 20],
    loadSeconds: 5,
    idleSeconds: 0.5,
    coldRuns: 7,
    eventSlug: "gala",
    image: Option.some("huia:test"),
    memory: "1g",
    cpus: "0.5",
  });
});

test.each([
  ["BENCH_PORT", "99999", "Expected a value between 1 and 65535"],
  ["BENCH_CONCURRENCIES", "1,ten", "Expected a finite number"],
  ["BENCH_CONCURRENCIES", "1.5", "Expected an integer"],
  ["BENCH_CONCURRENCIES", "1,10,", "Expected a value greater than 0"],
  ["BENCH_LOAD_SECONDS", "5s", "Expected a string representing a finite number"],
  ["BENCH_LOAD_SECONDS", "0", "Expected a value greater than 0"],
  ["BENCH_IDLE_SECONDS", "long", "Expected a string representing a finite number"],
  ["BENCH_COLD_RUNS", "few", "Expected a string representing a finite number"],
])("%s=%s is refused, naming the variable and what it accepts", async (name, value, accepted) => {
  const failure = await runFailure(withEnv(readBenchConfig, { [name]: value }));

  expect(failure).toBeInstanceOf(BenchSetupError);
  expect(failure).toMatchObject({ operation: "readBenchConfig", reason: "InvalidConfig" });
  expect(failure.message).toContain(name);
  expect(failure.message).toContain(accepted);
});

const stubServer = Effect.fnUntraced(function* (script: string) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = yield* spawner.spawn(ChildProcess.make(process.execPath, ["-e", script]));

  return { url: `http://127.0.0.1:${port}`, child, container: undefined, output: () => "" };
});

const waitForStub = Effect.fnUntraced(function* (script: string, timeoutMs: number) {
  yield* waitFor(yield* stubServer(script), "/", timeoutMs);
});

test("convex URLs come from the environment before .env.local", async () => {
  const file = path.join(tempDir(), ".env.local");
  writeFileSync(file, "VITE_CONVEX_URL=http://file\nVITE_CONVEX_SITE_URL=http://file-site\n");

  const env = { VITE_CONVEX_URL: "http://env", VITE_CONVEX_SITE_URL: "" };

  expect(await run(withEnv(localEnv(file), env))).toEqual({
    VITE_CONVEX_URL: "http://env",
    VITE_CONVEX_SITE_URL: "http://file-site",
  });
});

test("missing convex URLs ask for pnpm dev", async () => {
  const failure = await runFailure(withEnv(localEnv(path.join(tempDir(), "absent")), {}));

  expect(failure).toBeInstanceOf(BenchSetupError);
  expect(failure).toMatchObject({ operation: "localEnv", reason: "ConvexUrlsMissing" });
  expect(failure.message).toContain("pnpm dev");
});

test("an .env.local that cannot be read is reported with its path", async () => {
  const file = tempDir();

  const failure = await runFailure(withEnv(localEnv(file), {}));

  expect(failure).toBeInstanceOf(BenchSetupError);
  expect(failure).toMatchObject({ reason: "EnvLocalUnreadable" });
  expect(failure.message).toContain(file);
});

test("a process that is not running cannot be sampled", async () => {
  const failure = await runFailure(readProc(2 ** 22 + 12_345));

  expect(failure).toBeInstanceOf(ProcReadError);
  expect(failure).toMatchObject({
    operation: "readProc",
    reason: "ReadFailed",
    errorCode: "ENOENT",
  });
});

test.skipIf(process.platform !== "linux")(
  "the running process can be sampled on Linux",
  async () => {
    const sample = await run(readProc(process.pid));

    expect(sample.rssBytes).toBeGreaterThan(0);
  },
);

const STAY_UP = "setTimeout(() => {}, 5000)";

test("a server that answers is ready", async () => {
  await listen(port);

  await expect(run(waitForStub(STAY_UP, 2000))).resolves.toBeUndefined();
});

test("a server that comes up late is waited for", async () => {
  setTimeout(() => void listen(port), 150);

  await expect(run(waitForStub(STAY_UP, 3000))).resolves.toBeUndefined();
});

test("nothing answering before the deadline is a timeout", async () => {
  const failure = await runFailure(waitForStub(STAY_UP, 200));

  expect(failure).toBeInstanceOf(BenchServerError);
  expect(failure).toMatchObject({ operation: "waitFor", reason: "Timeout" });
});

test("a server that exits while starting is reported with its exit code", async () => {
  const failure = await runFailure(waitForStub("process.exit(3)", 5000));

  expect(failure).toBeInstanceOf(BenchServerError);
  expect(failure).toMatchObject({ reason: "Exited" });
  expect(failure.message).toContain("exited with code 3");
});

function fakeK6(script: string) {
  const dir = tempDir();
  const bin = path.join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(path.join(bin, "k6"), `#!/bin/sh\n${script}\n`);
  chmodSync(path.join(bin, "k6"), 0o755);
  vi.stubEnv("PATH", bin);
  mkdirSync(path.join(dir, "work"));

  return {
    scriptPath: path.join(dir, "work", "mix.js"),
    summary: path.join(dir, "work", "summary-7.json"),
  };
}

const WRITE_SUMMARY = `for a in "$@"; do case "$a" in SUMMARY_PATH=*) p="\${a#SUMMARY_PATH=}";; esac; done; printf '%s' "$SUMMARY_BODY" > "$p"`;

test("k6 results are read from its summary", async () => {
  vi.stubEnv(
    "SUMMARY_BODY",
    JSON.stringify({
      http_req_duration: { values: { "p(95)": 12.4, "p(99)": 30.6 } },
      http_reqs: { values: { count: 900 } },
    }),
  );

  const { scriptPath } = fakeK6(WRITE_SUMMARY);

  expect(await run(runK6(config, scriptPath, 7))).toEqual({ requests: 900, p95: 12, p99: 31 });
});

test("a missing k6 is told apart from a k6 that failed", async () => {
  vi.stubEnv("PATH", tempDir());

  const failure = await runFailure(runK6(config, path.join(tempDir(), "mix.js"), 7));

  expect(failure).toBeInstanceOf(K6Error);
  expect(failure).toMatchObject({ reason: "MissingExecutable", concurrency: 7, exitCode: null });
  expect(failure.message).toContain("install-k6");
});

test("exit code 99 means failed thresholds, not a missing k6", async () => {
  const { scriptPath } = fakeK6("exit 99");

  const failure = await runFailure(runK6(config, scriptPath, 7));

  expect(failure).toMatchObject({ reason: "ThresholdFailed", exitCode: 99 });
  expect(failure.message).not.toContain("install-k6");
});

test("any other non-zero exit is reported with its code", async () => {
  const { scriptPath } = fakeK6("exit 107");

  const failure = await runFailure(runK6(config, scriptPath, 7));

  expect(failure).toMatchObject({ reason: "NonZeroExit", exitCode: 107 });
});

test("a k6 stopped by a signal names the signal", async () => {
  const { scriptPath } = fakeK6("kill -TERM $$");

  const failure = await runFailure(runK6(config, scriptPath, 7));

  expect(failure).toMatchObject({ reason: "KilledBySignal", exitCode: null });
  expect(failure.message).toContain("SIGTERM");
});

test("a k6 that cannot be executed keeps its error code", async () => {
  const { scriptPath } = fakeK6("exit 0");
  chmodSync(path.join(path.dirname(path.dirname(scriptPath)), "bin", "k6"), 0o644);

  const failure = await runFailure(runK6(config, scriptPath, 7));

  expect(failure).toMatchObject({ reason: "SpawnFailed" });
  expect(failure.cause).toBeInstanceOf(Error);
});

test("a k6 that leaves no summary is reported as unreadable", async () => {
  const { scriptPath } = fakeK6("exit 0");

  const failure = await runFailure(runK6(config, scriptPath, 7));

  expect(failure).toMatchObject({ reason: "SummaryUnreadable", exitCode: 0 });
});

test.each([
  ["not JSON", "{broken"],
  ["missing the expected metrics", JSON.stringify({ http_reqs: { values: { count: 1 } } })],
])("a k6 summary that is %s is reported as invalid", async (_name, body) => {
  vi.stubEnv("SUMMARY_BODY", body);
  const { scriptPath } = fakeK6(WRITE_SUMMARY);

  const failure = await runFailure(runK6(config, scriptPath, 7));

  expect(failure).toMatchObject({ reason: "SummaryInvalid" });
});

function startBenchmark(bin: string, env: NodeJS.ProcessEnv = {}) {
  const child = spawn(process.execPath, [path.join(import.meta.dirname, "bench-server.ts")], {
    env: {
      PATH: bin,
      BENCH_PORT: String(port),
      VITE_CONVEX_URL: "http://convex",
      VITE_CONVEX_SITE_URL: "http://convex-site",
      ...env,
    },
    stdio: ["ignore", "ignore", "pipe"],
  });

  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));

  const exited = new Promise<{ code: number | null; stderr: string }>((resolve) => {
    child.on("close", (code) => resolve({ code, stderr }));
  });

  return { child, exited };
}

test.each([
  ["bun", {}, "bun could not be started (ENOENT)"],
  ["Docker", { BENCH_IMAGE: "huia:test" }, "Docker is not installed"],
])("a missing %s is reported without a stack trace", async (_name, env, message) => {
  const { code, stderr } = await startBenchmark(tempDir(), env).exited;

  expect(code).toBe(1);
  expect(stderr).toContain(message);
  expect(stderr).not.toContain("    at ");
});

test("interrupting the benchmark stops the server and removes its container", async () => {
  const bin = tempDir();
  const calls = path.join(bin, "calls");
  writeFileSync(
    path.join(bin, "docker"),
    `#!/bin/sh
if [ "$1" = run ]; then
  trap 'echo stopped >> "${calls}"; exit 0' TERM
  echo "run $3" >> "${calls}"
  while :; do /bin/sleep 0.05; done
fi
echo "$*" >> "${calls}"
`,
    { mode: 0o755 },
  );

  const { child, exited } = startBenchmark(bin, { BENCH_IMAGE: "huia:test" });

  await vi.waitUntil(() => existsSync(calls), { timeout: 10_000 });
  child.kill("SIGTERM");

  expect((await exited).code).toBe(143);

  const container = `huia-bench-${child.pid}-1`;

  expect(readFileSync(calls, "utf8")).toBe(`run ${container}\nstopped\nrm -f ${container}\n`);
}, 20_000);
