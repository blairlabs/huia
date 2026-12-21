import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BunFileSystem } from "@effect/platform-bun";
import { Effect, Layer, Path, Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { RegistryError } from "./errors.ts";
import { listTags, newerRelease } from "./registry.ts";

const tags = ["sha-abc1234", "v0.9.0", "v0.10.0", "v0.2.11", "latest"];

test("the newest release is chosen by version, ignoring development tags", () => {
  expect(newerRelease(tags, "v0.9.0")).toBe("v0.10.0");
  expect(newerRelease(["sha-abc1234"], "v0.9.0")).toBeNull();
});

test("an older release is never offered as an update", () => {
  expect(newerRelease(tags, "v0.10.0")).toBeNull();
  expect(newerRelease(tags, "v1.0.0")).toBeNull();
});

function dockerConfig(contents: string | undefined): void {
  const directory = mkdtempSync(path.join(tmpdir(), "huia-docker-"));

  if (contents !== undefined) writeFileSync(path.join(directory, "config.json"), contents);
  vi.stubEnv("DOCKER_CONFIG", directory);
}

function listTagsOnce() {
  return Effect.runPromise(
    Effect.result(listTags()).pipe(Effect.provide(Layer.merge(BunFileSystem.layer, Path.layer))),
  );
}

const login = JSON.stringify({ auths: { "ghcr.io": { auth: "dXNlcjp0b2tlbg==" } } });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("a machine with no saved login is told how to log in", async () => {
  dockerConfig(undefined);

  const result = await listTagsOnce();

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(RegistryError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "NoSavedLogin" });
  expect(Result.isFailure(result) && result.failure.message).toContain("sudo docker login ghcr.io");
});

test("a Docker config that cannot be read reports the file", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "huia-docker-"));
  mkdirSync(path.join(directory, "config.json"));
  vi.stubEnv("DOCKER_CONFIG", directory);

  const result = await listTagsOnce();

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    operation: "readFile",
    file: path.join(directory, "config.json"),
  });
});

test("a Docker config that is not JSON names the file instead of crashing", async () => {
  dockerConfig("{ not json");

  const result = await listTagsOnce();

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "ConfigInvalid",
  });
});

test("a login the registry refuses is reported as refused", async () => {
  dockerConfig(login);
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ errors: [] }, { status: 401 })));

  const result = await listTagsOnce();

  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "LoginRefused" });
});

test("a refused login with a plain-text body is still reported as refused", async () => {
  dockerConfig(login);
  vi.stubGlobal("fetch", () => Promise.resolve(new Response("denied", { status: 401 })));

  const result = await listTagsOnce();

  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "LoginRefused" });
  expect(Result.isFailure(result) && result.failure.message).toContain("sudo docker login ghcr.io");
});

test("a tag list error page that is not JSON is reported with its status", async () => {
  dockerConfig(login);
  vi.stubGlobal("fetch", (url: string) =>
    Promise.resolve(
      url.includes("/token")
        ? Response.json({ token: "t" })
        : new Response("<html>bad gateway</html>", { status: 502 }),
    ),
  );

  const result = await listTagsOnce();

  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "BadStatus" });
  expect(Result.isFailure(result) && result.failure.message).toContain("502");
});

test("a saved login with unsendable characters is reported without being printed", async () => {
  dockerConfig(JSON.stringify({ auths: { "ghcr.io": { auth: "bad\u0000auth" } } }));

  const result = await listTagsOnce();

  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "ConfigInvalid" });
  expect(Result.isFailure(result) && result.failure.message).not.toContain("bad");
});

test("tags from every page are collected by following the next link", async () => {
  dockerConfig(login);

  const pages = new Map([
    ["https://ghcr.io/token", Response.json({ token: "t" })],
    [
      "https://ghcr.io/v2/blairlabs/huia/tags/list",
      Response.json(
        { tags: ["v1.0.0"] },
        { headers: { link: '</v2/blairlabs/huia/tags/list?n=1&last=v1.0.0>; rel="next"' } },
      ),
    ],
    [
      "https://ghcr.io/v2/blairlabs/huia/tags/list?n=1&last=v1.0.0",
      Response.json({ tags: ["v1.1.0", "latest"] }),
    ],
  ]);

  vi.stubGlobal("fetch", (url: string) => {
    const key = url.replace(/\?n=1000$/, "").replace(/\?service=.*$/, "");
    const page = pages.get(key);

    if (!page) throw new Error(`Unexpected request ${url}`);

    return Promise.resolve(page);
  });

  expect(Result.getOrThrow(await listTagsOnce())).toEqual(["v1.0.0", "v1.1.0", "latest"]);
});

test("a tag list answered with an error status reports that status", async () => {
  dockerConfig(login);
  vi.stubGlobal("fetch", (url: string) =>
    Promise.resolve(
      url.includes("/token") ? Response.json({ token: "t" }) : Response.json({}, { status: 503 }),
    ),
  );

  const result = await listTagsOnce();

  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "BadStatus" });
  expect(Result.isFailure(result) && result.failure.message).toContain("503");
});

function tagPages(link: (url: string) => string | null): string[] {
  const requests: string[] = [];

  vi.stubGlobal("fetch", (url: string, request: RequestInit) => {
    if (url.includes("/token")) return Promise.resolve(Response.json({ token: "t" }));

    requests.push(`${new Headers(request.headers).get("authorization")} ${url}`);

    if (requests.length > 5) throw new Error(`Still paging after ${requests.length} requests`);

    const next = link(url);

    return Promise.resolve(
      Response.json({ tags: ["v1.0.0"] }, next ? { headers: { link: next } } : {}),
    );
  });

  return requests;
}

test.each([
  ["another host", "https://registry.example/v2/blairlabs/huia/tags/list?last=v1.0.0"],
  ["plain HTTP", "http://ghcr.io/v2/blairlabs/huia/tags/list?last=v1.0.0"],
  ["another port", "https://ghcr.io:8443/v2/blairlabs/huia/tags/list?last=v1.0.0"],
])("a next link to %s is refused without sending the registry token", async (_, next) => {
  dockerConfig(login);
  const requests = tagPages((url) => (url.includes("last=") ? null : `<${next}>; rel="next"`));

  const result = await listTagsOnce();

  expect(requests).toEqual(["Bearer t https://ghcr.io/v2/blairlabs/huia/tags/list?n=1000"]);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "UnexpectedResponse",
  });
  expect(Result.isFailure(result) && result.failure.message).toContain(new URL(next).origin);
  expect(Result.isFailure(result) && result.failure.message).not.toContain("Try again later");
});

test.each([
  ["repeats the same page", () => '</v2/blairlabs/huia/tags/list?n=1000>; rel="next"'],
  [
    "cycles between pages",
    (url: string) =>
      url.includes("last=")
        ? '</v2/blairlabs/huia/tags/list?n=1000>; rel="next"'
        : '</v2/blairlabs/huia/tags/list?n=1000&last=v1.0.0>; rel="next"',
  ],
])("a next link that %s stops paging with an error", async (_, link) => {
  dockerConfig(login);
  tagPages(link);

  const result = await listTagsOnce();

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "UnexpectedResponse",
  });
  expect(Result.isFailure(result) && result.failure.message).not.toContain("Try again later");
});
