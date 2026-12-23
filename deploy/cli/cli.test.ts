import { createServer } from "node:http";
import type { Server } from "node:http";
import path from "node:path";
import { ConfigProvider, Effect, FileSystem, Layer, Runtime, Stdio } from "effect";
import { Dns } from "effect/net";
import { ChildProcessSpawner } from "effect/process";
import { TestConsole, TestTerminal } from "effect/testing";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { z } from "zod";
import { outboundHttpClientLayer } from "../../convex/lib/outboundHttp.ts";
import type { JsonValue } from "../../shared/json.ts";
import { recordCommands } from "./commands-test-helper.ts";
import {
  emptyDirectory,
  fileExists,
  filesLayer,
  readFile,
  runFiles,
  tempDirectory,
  writeFile,
} from "./files-test-helper.ts";
import { ServerLockError } from "./errors.ts";

const root = await tempDirectory("huia-cli-");

vi.stubEnv("HUIA_ROOT", root);

const { runHuia } = await import("./cli.ts");

const { cloudflareTestLayer } = await import("./cloudflare.ts");

const { ConvexCli, convexCliLayerWithoutDependencies, convexCliTestLayer } =
  await import("./convex-cli.ts");

const { Docker, dockerLayer, dockerTestLayer, writeServiceFiles } = await import("./docker.ts");

const { providerApiTestLayer } = await import("./provider-api.ts");

const { registryTestLayer } = await import("./registry.ts");

const { ServerLock, serverLockTestLayer } = await import("./server-lock.ts");

beforeEach(async () => {
  await emptyDirectory(root);
});

type Run = { exitCode: number; stdout: string; stderr: string; terminal: string };

async function huia(
  args: readonly string[],
  {
    input = "",
    terminal = true,
    docker = dockerTestLayer,
    convex = convexCliTestLayer,
    lock = serverLockTestLayer,
    env = {},
  }: {
    input?: string;
    terminal?: boolean;
    docker?: typeof dockerTestLayer;
    convex?: typeof convexCliTestLayer;
    lock?: typeof serverLockTestLayer;
    env?: Record<string, string>;
  } = {},
): Promise<Run> {
  const layer = Layer.mergeAll(
    TestTerminal.layer(),
    TestConsole.layer,
    filesLayer,
    Stdio.layerTest({
      args: Effect.succeed(args),
      stdinIsTerminal: Effect.succeed(terminal),
      stdoutIsTerminal: Effect.succeed(terminal),
    }),
    Layer.succeed(
      ChildProcessSpawner.ChildProcessSpawner,
      ChildProcessSpawner.make(() =>
        Effect.die("The deploy CLI spawns only through Docker and ConvexCli."),
      ),
    ),
    docker,
    convex,
    lock,
    ConfigProvider.layer(ConfigProvider.fromEnv({ env })),
    cloudflareTestLayer,
    providerApiTestLayer,
    registryTestLayer,
    outboundHttpClientLayer,
    Dns.layerStatic({}),
  );

  return await Effect.runPromise(
    Effect.gen(function* () {
      yield* TestTerminal.inputText(input);

      const exit = yield* Effect.exit(runHuia);
      let exitCode = -1;

      Runtime.defaultTeardown(exit, (code) => {
        exitCode = code;
      });

      return {
        exitCode,
        stdout: (yield* TestConsole.logLines).join("\n"),
        stderr: (yield* TestConsole.errorLines).join("\n"),
        terminal: (yield* TestTerminal.output).join(""),
      };
    }).pipe(Effect.provide(layer)),
  );
}

async function settings(lines: readonly string[]): Promise<void> {
  await writeFile(path.join(root, ".env"), `${lines.join("\n")}\n`);
}

test("an unknown setup step prints the usage and exits with status 1", async () => {
  const result = await huia(["setup", "bogus"]);

  expect(result.exitCode).toBe(1);
  expect(result.stdout).toContain("huia setup [flags] [<step>]");
  expect(result.stderr).toContain('Invalid value for argument <step>: "bogus"');
});

test.each([
  ["set", { CONVEX_DEPLOY_KEY: "prod:key" }, "prod:key"],
  ["empty", { CONVEX_DEPLOY_KEY: "" }, ""],
  ["missing", {}, ""],
])(
  "deploy-backend passes a deploy key that is %s to Convex without printing it",
  async (_name, env, key) => {
    const { spawned, layer } = recordCommands(() => ({ code: key ? 0 : 1 }));
    const convex = convexCliLayerWithoutDependencies.pipe(Layer.provide(layer));

    const result = await huia(["deploy-backend"], { convex, env });

    expect(spawned.map(({ options }) => options.env)).toEqual([{ CONVEX_DEPLOY_KEY: key }]);
    expect(result.exitCode).toBe(key ? 0 : 1);
    expect(`${result.stdout}${result.stderr}`).not.toContain("prod:key");
  },
);

test("an unknown command prints the usage and exits with status 1", async () => {
  const result = await huia(["bogus"]);

  expect(result.exitCode).toBe(1);
  expect(result.stdout).toContain("USAGE");
});

test("a step that needs a missing setting names it and exits with status 1", async () => {
  const result = await huia(["setup", "admin"]);

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain("CONVEX_URL is missing from");
  expect(result.stderr).toContain("Run huia setup.");
});

test.each([["setup"], ["update"]])(
  "%s without a terminal says to run it in one and exits with status 1 before doing anything",
  async (command) => {
    const result = await huia([command], { terminal: false });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Run this in a terminal.");
    expect(result.stdout).toBe("");
  },
);

test("version runs without a terminal", async () => {
  const result = await huia(["version"], { terminal: false });

  expect(result.stderr).not.toContain("Run this in a terminal.");
  expect(result.stderr).toContain("No release is recorded in");
  expect(result.stderr).toContain("Run the Huia installer again.");
  expect(result.exitCode).toBe(1);
});

test("quitting at a prompt stops setup without an error message", async () => {
  const result = await huia(["setup", "site"], { input: "" });

  expect(result.exitCode).toBe(130);
  expect(result.stderr).toBe("");
});

test("a saved address that is not a URL stops setup start before it writes anything", async () => {
  await settings([
    "HUIA_APP_URL='not a url'",
    "HUIA_SITE=caddy",
    "CONVEX_URL=https://x.convex.cloud",
    "CONVEX_SITE_URL=https://x.convex.site",
    "AUTH_PROXY_SECRET=secret",
  ]);
  await writeFile(path.join(root, "release"), "v1.0.0\n");

  const result = await huia(["setup", "start"]);

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain("HUIA_APP_URL not a url is not a URL.");
  expect(result.stderr).toContain("Run huia setup site");
  expect(
    (await runFiles(FileSystem.FileSystem.use((fs) => fs.readDirectory(root)))).toSorted(),
  ).toEqual([".env", "release"]);
});

test("an issuer typed with credentials is asked for again instead of ending setup", async () => {
  await settings(["HUIA_APP_URL=https://events.example.org"]);

  const result = await huia(["setup", "sign-in"], {
    input: "y\nhttps://user:pw@sso.example.org/\n",
  });

  expect(result.stdout).toContain("Enter the full issuer URL, starting with https://");
  expect(result.stderr).not.toContain("could not be built");
  expect(result.exitCode).toBe(130);
});

test("sign-in keeps asking for the issuer with the same messages until it loads", async () => {
  await settings(["HUIA_APP_URL=https://events.example.org"]);

  const result = await huia(["setup", "sign-in"], {
    input: "y\nhttp://insecure.example.org\nhttps://127.0.0.1:1/\n",
  });

  expect(result.stdout).toContain("Enter the full issuer URL, starting with https://");
  expect(result.stdout).toContain(
    "Could not load https://127.0.0.1:1/.well-known/openid-configuration. Check the issuer URL.",
  );
  expect(result.exitCode).toBe(130);
});

const servers: Server[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

async function convexAnswering(
  answers: readonly JsonValue[],
): Promise<{ url: string; calls: () => number }> {
  let calls = 0;

  const server = createServer((_request, response) => {
    const answer = answers[Math.min(calls, answers.length - 1)];

    calls += 1;
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(answer));
  });

  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  return {
    url: `http://127.0.0.1:${z.object({ port: z.number() }).parse(server.address()).port}`,
    calls: () => calls,
  };
}

async function setupAdmin(url: string, input: string) {
  await settings([`CONVEX_URL=${url}`, "CONVEX_DEPLOY_KEY=prod:key"]);

  return await huia(["setup", "admin"], { input });
}

const ADMIN_ANSWERS = "Ann\nann@example.org\ncorrect-horse-battery\ncorrect-horse-battery\n";

test("an Admin that Convex rejects with a message is asked for again until it is accepted", async () => {
  const convex = await convexAnswering([
    { status: "error", errorMessage: "Server Error", errorData: "That email is already an Admin." },
    { status: "success" },
  ]);

  const result = await setupAdmin(convex.url, ADMIN_ANSWERS + ADMIN_ANSWERS);

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain("That email is already an Admin.");
  expect(result.stdout).toContain("ann@example.org is an admin.");
  expect(result.stdout).toContain("Finished admin.");
  expect(convex.calls()).toBe(2);
});

test("declining a retry after a network failure ends the step without repeating the message", async () => {
  const convex = await convexAnswering([{ status: "success" }]);
  const [server] = servers.splice(0);
  await new Promise((resolve) => {
    server?.close(resolve);
  });

  const result = await setupAdmin(convex.url, `${ADMIN_ANSWERS}n\n`);

  expect(result.exitCode).toBe(1);
  expect(result.terminal).toContain("Could not reach 127.0.0.1");
  expect(result.stderr).toContain("Stopped without trying");
  expect(result.stderr).not.toContain("Could not reach");
});

test("a Convex failure with no user message ends the step instead of asking again", async () => {
  const convex = await convexAnswering([
    { status: "error", errorMessage: "Uncaught TypeError in createAdmin", errorData: null },
  ]);

  const result = await setupAdmin(convex.url, ADMIN_ANSWERS + ADMIN_ANSWERS);

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain("Uncaught TypeError in createAdmin");
  expect(convex.calls()).toBe(1);
});

test("setup records each finished step and continues from the first unfinished one", async () => {
  await writeFile(path.join(root, "progress"), ["site", "convex", "backend"].join("\n"));

  const result = await huia(["setup"]);

  expect(result.stdout).toContain("== 4/9 Create the first admin ==");
  expect(result.stdout).not.toContain("Choose how people reach Huia");
  expect(result.stderr).toContain("CONVEX_URL is missing from");
});

test("logs with no installed service shows nothing and succeeds without a terminal", async () => {
  const result = await huia(["logs", "--tail", "5", "--no-follow"], { terminal: false });

  expect(result).toMatchObject({ exitCode: 0, stdout: "", stderr: "" });
});

test("logs names a service it cannot check and exits with status 1", async () => {
  await writeFile(path.join(root, "caddy"), "not a directory");

  const result = await huia(["logs"]);

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain(path.join(root, "caddy", "compose.yaml"));
});

test("a yes answered with Enter asks for the DSN instead of submitting a blank one", async () => {
  const answered = await huia(["setup", "error-tracking"], { input: "y\n" });

  expect(answered.terminal).toContain("DSN from your Sentry project");
  expect(answered.stdout).not.toContain("Error reporting is off.");
  expect(answered.exitCode).toBe(130);

  const result = await huia(["setup", "error-tracking"], {
    input: "y\nhttps://key@errors.example.org/1\n",
  });

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain("Error reporting is on.");
  expect(await readFile(path.join(root, "huia", ".env"))).toContain(
    "VITE_SENTRY_DSN=https://key@errors.example.org/1",
  );
});

test("error tracking can be turned off when another service cannot be checked", async () => {
  await runFiles(writeServiceFiles("huia"));
  await writeFile(path.join(root, "caddy"), "not a directory");

  const result = await huia(["setup", "error-tracking"], { input: "n\n" });

  expect(result).toMatchObject({ exitCode: 0, stderr: "" });
});

test("help prints the usage and exits with status 0", async () => {
  const result = await huia(["help"]);

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain("SUBCOMMANDS");
});

test("update with an empty release moves to the newest release", async () => {
  await settings(["CONVEX_DEPLOY_KEY=prod:key"]);
  await writeFile(path.join(root, "release"), "v1.0.0\n");

  const result = await huia(["update", ""]);

  expect(result).toMatchObject({ exitCode: 0, stderr: "" });
  expect(result.stdout).toContain("Huia is on v1.1.0.");
});

test("setup stripe creates the webhook for a new account", async () => {
  await settings(["CONVEX_DEPLOY_KEY=prod:key", "CONVEX_SITE_URL=https://test.convex.site"]);

  const result = await huia(["setup", "stripe"], { input: "rk_test_key\n" });

  expect(result).toMatchObject({ exitCode: 0, stderr: "" });
  expect(result.stdout).toContain("Stripe sends payment events to https://test.convex.site/");
});

test("setup email saves a sender whose domain Resend verifies", async () => {
  await settings(["CONVEX_DEPLOY_KEY=prod:key"]);

  const result = await huia(["setup", "email"], {
    input: "re_key\nClub <events@mail.example.org>\n",
  });

  expect(result).toMatchObject({ exitCode: 0, stderr: "" });
  expect(result.stdout).toContain("Huia sends email as Club <events@mail.example.org>.");
});

test("update to a named release pins it for the service and records it", async () => {
  await settings(["CONVEX_DEPLOY_KEY=prod:key"]);
  await writeFile(path.join(root, "release"), "v1.0.0\n");

  const result = await huia(["update", "v1.1.0"]);

  expect(result).toMatchObject({ exitCode: 0, stderr: "" });
  expect(result.stdout).toContain("Huia is on v1.1.0.");

  const pinned = (await readFile(path.join(root, "release"))).trim();

  expect(pinned).toMatch(/^v1\.1\.0@sha256:/);
  expect(await readFile(path.join(root, "huia", ".env"))).toContain(pinned);
});

const heldLock = Layer.succeed(ServerLock, {
  acquire: (command) =>
    Effect.fail(
      new ServerLockError({
        operation: "acquire",
        reason: "HeldByAnotherCommand",
        command,
        message: "Another command is running.",
      }),
    ),
});

test.each([["setup"], ["update"]])(
  "%s changes nothing and exits with status 1 while another command holds the lock",
  async (command) => {
    await settings(["CONVEX_DEPLOY_KEY=prod:key"]);
    await writeFile(path.join(root, "release"), "v1.0.0\n");

    const result = await huia([command], { lock: heldLock });

    expect(result).toMatchObject({ exitCode: 1, stdout: "", terminal: "" });
    expect(result.stderr).toBe("Another command is running.");
    expect(await readFile(path.join(root, "release"))).toBe("v1.0.0\n");
  },
);

test.each([["logs"], ["version"], ["help"], ["deploy-backend"], ["write-files"]])(
  "%s runs while another command holds the lock",
  async (command) => {
    await writeFile(path.join(root, "release"), "v1.0.0\n");

    const result = await huia([command], { lock: heldLock });

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
  },
);

test("setup stops and releases the lock when its terminal closes", async () => {
  await settings(["CONVEX_DEPLOY_KEY=prod:key", "HUIA_APP_URL=https://events.example.org"]);

  let released = false;

  const lock = Layer.succeed(ServerLock, {
    acquire: () =>
      Effect.addFinalizer(() =>
        Effect.sync(() => {
          released = true;
        }),
      ),
  });

  const convex = Layer.mock(ConvexCli, {
    readEnv: () =>
      Effect.andThen(
        Effect.sync(() => process.emit("SIGHUP", "SIGHUP")),
        Effect.never,
      ),
  });

  const result = await huia(["setup", "backend"], { convex, lock });

  expect(result).toMatchObject({ exitCode: 130, stderr: "" });
  expect(released).toBe(true);
});

test("a terminal that closes during a proxy switch lets the switch finish", async () => {
  await settings(["HUIA_SITE=cloudflared", "HUIA_APP_URL=https://events.example.org"]);
  await runFiles(writeServiceFiles("cloudflared"));

  const result = await huia(["setup", "site"], {
    input: "\nevents.example.org\n",
    docker: Layer.mock(Docker, {
      composeDown: () =>
        Effect.andThen(
          Effect.sync(() => process.emit("SIGHUP", "SIGHUP")),
          Effect.sleep("10 millis"),
        ),
    }),
  });

  expect(result.exitCode).toBe(130);
  expect(await fileExists(path.join(root, "cloudflared"))).toBe(false);
  expect(await readFile(path.join(root, ".env"))).toContain("HUIA_SITE=caddy");
});

test("logs stops every docker process it started when its terminal closes", async () => {
  await runFiles(Effect.all([writeServiceFiles("huia"), writeServiceFiles("caddy")]));
  await emptyDirectory(path.join(root, "bin"));
  await writeFile(
    path.join(root, "bin", "docker"),
    '#!/bin/sh\necho $$ >"$3/pid.new"\nmv "$3/pid.new" "$3/pid"\nexec sleep 60\n',
    0o700,
  );

  const { PATH } = process.env;

  vi.stubEnv("PATH", `${path.join(root, "bin")}:${PATH}`);
  onTestFinished(() => {
    vi.stubEnv("PATH", PATH);
  });

  const pidFiles = ["huia", "caddy"].map((service) => path.join(root, service, "pid"));
  const running = huia(["logs"], { docker: dockerLayer, terminal: false });

  await vi.waitFor(async () => {
    expect(await Promise.all(pidFiles.map(fileExists))).toEqual([true, true]);
  });
  process.emit("SIGHUP", "SIGHUP");

  expect(await running).toMatchObject({ exitCode: 130, stderr: "" });

  for (const file of pidFiles) {
    const pid = Number(await readFile(file));

    expect(pid).toBeGreaterThan(0);
    expect(() => process.kill(pid, 0)).toThrow("ESRCH");
  }
});

test("setup and update hold the lock until their last change is made", async () => {
  await settings(["CONVEX_DEPLOY_KEY=prod:key"]);
  await writeFile(path.join(root, "release"), "v1.0.0\n");

  const atRelease: Record<string, string> = {};

  const lock = Layer.succeed(ServerLock, {
    acquire: (command) =>
      Effect.addFinalizer(() =>
        Effect.promise(async () => {
          atRelease[command] = await readFile(
            path.join(root, command === "setup" ? "progress" : "release"),
          );
        }),
      ),
  });

  await huia(["setup", "error-tracking"], { input: "n\n", lock });
  await huia(["update"], { lock });

  expect(atRelease.setup).toBe("error-tracking\n");
  expect(atRelease.update).toMatch(/^v1\.1\.0@sha256:/);
});

test("update stops before it deploys the backend when it cannot check a service", async () => {
  await settings(["CONVEX_DEPLOY_KEY=prod:key"]);
  await writeFile(path.join(root, "release"), "v1.0.0\n");
  await writeFile(path.join(root, "caddy"), "not a directory");

  const result = await huia(["update", "v1.1.0"], {
    docker: Layer.mock(Docker, {
      pullImage: (image) =>
        Effect.succeed([`${image.slice(0, image.lastIndexOf(":"))}@sha256:${"1".repeat(64)}`]),
    }),
  });

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain(path.join(root, "caddy", "compose.yaml"));
  expect(await readFile(path.join(root, "release"))).toBe("v1.0.0\n");
});

test("setup site stops before it changes anything when it cannot check the old proxy", async () => {
  await writeFile(path.join(root, "cloudflared"), "not a directory");

  const result = await huia(["setup", "site"], { input: "\nevents.example.org\n" });

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain(path.join(root, "cloudflared", "compose.yaml"));
  expect(await fileExists(path.join(root, "caddy"))).toBe(false);
});

test("the backend step saves the deployment's URLs and the proxy secret", async () => {
  await settings(["CONVEX_DEPLOY_KEY=prod:key", "HUIA_APP_URL=https://events.example.org"]);

  const result = await huia(["setup", "backend"]);

  expect(result).toMatchObject({ exitCode: 0, stderr: "" });

  const saved = await readFile(path.join(root, ".env"));

  expect(saved).toContain("CONVEX_URL=https://test.convex.cloud");
  expect(saved).toMatch(/AUTH_PROXY_SECRET=[\da-f]{64}/);
});
