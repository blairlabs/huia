import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { createServer as createTcpServer } from "node:net";
import type { Server as TcpServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { ConfigProvider, Effect, FileSystem, Predicate } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import {
  ConvexLocalConfigError,
  convexProcessEnv,
  isOwnBackend,
  readConvexTarget,
  readLocalConvexSiteUrl,
} from "./convex.ts";

const antigravityTemp = "/home/developer/.t3/userdata/antigravity-tmp/ac0a3dfd6ddd/run-Z3MAVm";

const servers: Array<Server | TcpServer> = [];

afterEach(() => {
  vi.unstubAllEnvs();

  for (const server of servers.splice(0)) server.close();
});

function run<A, E>(program: Effect.Effect<A, E, FileSystem.FileSystem>): Promise<A> {
  return Effect.runPromise(Effect.provide(program, NodeServices.layer));
}

function configFile(content?: string): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "convex-config-")), "config.json");

  if (content !== undefined) writeFileSync(file, content);

  return file;
}

function portOf(server: Server | TcpServer): number {
  const address = server.address();

  return Predicate.isObject(address) && Predicate.isNumber(address.port) ? address.port : 0;
}

function listen(status: number): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer((_req, res) => res.writeHead(status).end("{}"));
    servers.push(server);
    server.listen(0, "127.0.0.1", () => resolve(portOf(server)));
  });
}

test.skipIf(process.platform === "win32")(
  "local Convex uses a short temp path under Antigravity",
  () => {
    vi.stubEnv("TMPDIR", antigravityTemp);

    expect(convexProcessEnv({ kind: "local" }).TMPDIR).toBe("/tmp");
  },
);

test.skipIf(process.platform === "win32")(
  "local Convex keeps a custom temp path outside Antigravity",
  () => {
    const customTemp = "/tmp/huia-custom";
    vi.stubEnv("TMPDIR", customTemp);

    expect(convexProcessEnv({ kind: "local" }).TMPDIR).toBe(customTemp);
  },
);

test("cloud Convex inherits the Antigravity temp path", () => {
  vi.stubEnv("TMPDIR", antigravityTemp);

  expect(convexProcessEnv({ kind: "cloud", deployment: "dev:huia" }).TMPDIR).toBe(antigravityTemp);
});

test.each([
  ["dev:from-env", "dev:from-env"],
  ["", "dev:from-file"],
])(
  "CONVEX_DEPLOYMENT=%s targets %s when .env.local names dev:from-file",
  async (value, deployment) => {
    const target = await Effect.runPromise(
      readConvexTarget().pipe(
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromEnv({ env: { CONVEX_DEPLOYMENT: value } }),
        ),
        Effect.provide(
          FileSystem.layerNoop({
            exists: () => Effect.succeed(true),
            readFileString: () => Effect.succeed("CONVEX_DEPLOYMENT=dev:from-file\n"),
          }),
        ),
      ),
    );

    expect(target).toEqual({ kind: "cloud", deployment });
  },
);

test("a missing backend config means no local backend", async () => {
  expect(await run(readLocalConvexSiteUrl(configFile()))).toBeUndefined();
});

test("a backend config without the expected ports is ignored", async () => {
  const file = configFile(JSON.stringify({ ports: { cloud: "3210" }, adminKey: "key" }));

  expect(await run(readLocalConvexSiteUrl(file))).toBeUndefined();
});

test("the site URL comes from the backend config's site port", async () => {
  const file = configFile(JSON.stringify({ ports: { cloud: 3210, site: 3211 }, adminKey: "key" }));

  expect(await run(readLocalConvexSiteUrl(file))).toBe("http://127.0.0.1:3211");
});

test("a backend config that is not JSON is reported with its path", async () => {
  const file = configFile("{not json");

  const failure = await run(Effect.flip(readLocalConvexSiteUrl(file)));

  expect(failure).toBeInstanceOf(ConvexLocalConfigError);
  expect(failure).toMatchObject({
    operation: "readLocalBackendConfig",
    reason: "InvalidJson",
    path: file,
  });
});

test("a backend config that cannot be read is reported with its error code", async () => {
  const file = configFile();
  mkdirSync(file);

  const failure = await run(Effect.flip(readLocalConvexSiteUrl(file)));

  expect(failure).toBeInstanceOf(ConvexLocalConfigError);
  expect(failure).toMatchObject({ reason: "ReadFailed", path: file, errorCode: "EISDIR" });
});

test("a backend that accepts the admin key is this checkout's own", async () => {
  const cloud = await listen(200);

  expect(await run(isOwnBackend({ ports: { cloud, site: cloud + 1 }, adminKey: "key" }))).toBe(
    true,
  );
});

test("a backend that rejects the admin key belongs to another checkout", async () => {
  const cloud = await listen(401);

  expect(await run(isOwnBackend({ ports: { cloud, site: cloud + 1 }, adminKey: "key" }))).toBe(
    false,
  );
});

test("a port nobody listens on is not this checkout's backend", async () => {
  const cloud = await listen(200);
  servers.pop()?.close();

  expect(await run(isOwnBackend({ ports: { cloud, site: cloud + 1 }, adminKey: "key" }))).toBe(
    false,
  );
});

test("a port held by something that does not speak HTTP is not this checkout's backend", async () => {
  const cloud = await new Promise<number>((resolve) => {
    const server = createTcpServer((socket) => {
      socket.end("SSH-2.0-OpenSSH_9.6\r\n");
    });

    servers.push(server);
    server.listen(0, "127.0.0.1", () => resolve(portOf(server)));
  });

  expect(await run(isOwnBackend({ ports: { cloud, site: cloud + 1 }, adminKey: "key" }))).toBe(
    false,
  );
});

test("an admin key that cannot be sent as a header is a defect", async () => {
  const cloud = await listen(200);

  await expect(
    run(isOwnBackend({ ports: { cloud, site: cloud + 1 }, adminKey: "bad\nkey" })),
  ).rejects.toBeInstanceOf(TypeError);
});
