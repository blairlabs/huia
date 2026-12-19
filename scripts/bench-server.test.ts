import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { Predicate, Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";

const servers: Server[] = [];
const children: ChildProcess[] = [];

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

vi.stubEnv("BENCH_PORT", String(port));

const {
  BenchServerError,
  BenchSetupError,
  K6Error,
  ProcReadError,
  localEnv,
  readProc,
  runK6,
  waitFor,
} = await import("./bench-server.ts");

afterEach(() => {
  vi.unstubAllEnvs();

  for (const server of servers.splice(0)) server.close();

  for (const child of children.splice(0)) child.kill();
});

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), "bench-test-"));
}

function stubChild(script: string) {
  const child = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "ignore", "pipe"] });
  children.push(child);

  return { child, container: undefined, output: () => "" };
}

test("convex URLs come from the environment before .env.local", () => {
  const file = path.join(tempDir(), ".env.local");
  writeFileSync(file, "VITE_CONVEX_URL=http://file\nVITE_CONVEX_SITE_URL=http://file-site\n");

  const env = { VITE_CONVEX_URL: "http://env" };

  expect(localEnv(file, env)).toEqual(
    Result.succeed({ VITE_CONVEX_URL: "http://env", VITE_CONVEX_SITE_URL: "http://file-site" }),
  );
});

test("missing convex URLs ask for pnpm dev", () => {
  const failure = Result.getOrThrow(Result.flip(localEnv(path.join(tempDir(), "absent"), {})));

  expect(failure).toBeInstanceOf(BenchSetupError);
  expect(failure).toMatchObject({ operation: "localEnv", reason: "ConvexUrlsMissing" });
  expect(failure.message).toContain("pnpm dev");
});

test("an .env.local that cannot be read is reported with its path", () => {
  const file = tempDir();

  const failure = Result.getOrThrow(Result.flip(localEnv(file, {})));

  expect(failure).toBeInstanceOf(BenchSetupError);
  expect(failure).toMatchObject({ reason: "EnvLocalUnreadable" });
  expect(failure.message).toContain(file);
});

test("a process that is not running cannot be sampled", () => {
  const failure = Result.getOrThrow(Result.flip(readProc(2 ** 22 + 12_345)));

  expect(failure).toBeInstanceOf(ProcReadError);
  expect(failure).toMatchObject({
    operation: "readProc",
    reason: "ReadFailed",
    errorCode: "ENOENT",
  });
});

test.skipIf(process.platform !== "linux")("the running process can be sampled on Linux", () => {
  const sample = Result.getOrThrow(readProc(process.pid));

  expect(sample.rssBytes).toBeGreaterThan(0);
});

test("a server that answers is ready", async () => {
  await listen(port);

  expect(await waitFor(stubChild("setTimeout(() => {}, 5000)"), "/", 2000)).toEqual(
    Result.succeed(undefined),
  );
});

test("a server that comes up late is waited for", async () => {
  setTimeout(() => void listen(port), 150);

  expect(await waitFor(stubChild("setTimeout(() => {}, 5000)"), "/", 3000)).toEqual(
    Result.succeed(undefined),
  );
});

test("nothing answering before the deadline is a timeout", async () => {
  const failure = Result.getOrThrow(
    Result.flip(await waitFor(stubChild("setTimeout(() => {}, 5000)"), "/", 200)),
  );

  expect(failure).toBeInstanceOf(BenchServerError);
  expect(failure).toMatchObject({ operation: "waitFor", reason: "Timeout" });
});

test("a server that exits while starting is reported with its exit code", async () => {
  const server = stubChild("process.exit(3)");
  await new Promise<void>((resolve) => {
    server.child.once("exit", () => resolve());
  });

  const failure = Result.getOrThrow(Result.flip(await waitFor(server, "/", 2000)));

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

  expect(await runK6(scriptPath, 7)).toEqual(Result.succeed({ requests: 900, p95: 12, p99: 31 }));
});

test("a missing k6 is told apart from a k6 that failed", async () => {
  vi.stubEnv("PATH", tempDir());

  const failure = Result.getOrThrow(Result.flip(await runK6(path.join(tempDir(), "mix.js"), 7)));

  expect(failure).toBeInstanceOf(K6Error);
  expect(failure).toMatchObject({ reason: "MissingExecutable", concurrency: 7, exitCode: null });
  expect(failure.message).toContain("install-k6");
});

test("exit code 99 means failed thresholds, not a missing k6", async () => {
  const { scriptPath } = fakeK6("exit 99");

  const failure = Result.getOrThrow(Result.flip(await runK6(scriptPath, 7)));

  expect(failure).toMatchObject({ reason: "ThresholdFailed", exitCode: 99 });
  expect(failure.message).not.toContain("install-k6");
});

test("any other non-zero exit is reported with its code", async () => {
  const { scriptPath } = fakeK6("exit 107");

  const failure = Result.getOrThrow(Result.flip(await runK6(scriptPath, 7)));

  expect(failure).toMatchObject({ reason: "NonZeroExit", exitCode: 107 });
});

test("a k6 stopped by a signal names the signal", async () => {
  const { scriptPath } = fakeK6("kill -TERM $$");

  const failure = Result.getOrThrow(Result.flip(await runK6(scriptPath, 7)));

  expect(failure).toMatchObject({ reason: "KilledBySignal", exitCode: null });
  expect(failure.message).toContain("SIGTERM");
});

test("a k6 that cannot be executed keeps its error code", async () => {
  const { scriptPath } = fakeK6("exit 0");
  chmodSync(path.join(path.dirname(path.dirname(scriptPath)), "bin", "k6"), 0o644);

  const failure = Result.getOrThrow(Result.flip(await runK6(scriptPath, 7)));

  expect(failure).toMatchObject({ reason: "SpawnFailed" });
  expect(failure.cause).toBeInstanceOf(Error);
});

test("a k6 that leaves no summary is reported as unreadable", async () => {
  const { scriptPath } = fakeK6("exit 0");

  const failure = Result.getOrThrow(Result.flip(await runK6(scriptPath, 7)));

  expect(failure).toMatchObject({ reason: "SummaryUnreadable", exitCode: 0 });
});

test.each([
  ["not JSON", "{broken"],
  ["missing the expected metrics", JSON.stringify({ http_reqs: { values: { count: 1 } } })],
])("a k6 summary that is %s is reported as invalid", async (_name, body) => {
  vi.stubEnv("SUMMARY_BODY", body);
  const { scriptPath } = fakeK6(WRITE_SUMMARY);

  const failure = Result.getOrThrow(Result.flip(await runK6(scriptPath, 7)));

  expect(failure).toMatchObject({ reason: "SummaryInvalid" });
});
