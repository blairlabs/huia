import path from "node:path";
import { ConfigProvider, Effect, FileSystem, Layer, Result } from "effect";
import { beforeEach, expect, test } from "vite-plus/test";
import { RegistryError } from "./errors.ts";
import { filesLayer, runFiles, tempDirectory, writeFile } from "./files-test-helper.ts";
import { answerRequests } from "./http-test-helper.ts";
import { Registry, newerRelease, registryLayerWithoutDependencies } from "./registry.ts";

const tags = ["sha-abc1234", "v0.9.0", "v0.10.0", "v0.2.11", "latest"];

test("the newest release is chosen by version, ignoring development tags", () => {
  expect(newerRelease(tags, "v0.9.0")).toBe("v0.10.0");
  expect(newerRelease(["sha-abc1234"], "v0.9.0")).toBeNull();
});

test("an older release is never offered as an update", () => {
  expect(newerRelease(tags, "v0.10.0")).toBeNull();
  expect(newerRelease(tags, "v1.0.0")).toBeNull();
});

const env = new Map<string, string>();

async function dockerConfig(contents: string | undefined): Promise<void> {
  const directory = await tempDirectory("huia-docker-");

  if (contents !== undefined) await writeFile(path.join(directory, "config.json"), contents);
  env.set("DOCKER_CONFIG", directory);
}

type Http = ReturnType<typeof answerRequests>;

const noRequests = answerRequests(({ url }) => {
  throw new Error(`Unexpected request ${url}`);
});

/** A registry that grants a token and answers every other request with `page`. */
function registryAnswering(page: (request: Request) => Response): Http {
  return answerRequests((request) =>
    request.url.includes("/token") ? Response.json({ token: "t" }) : page(request),
  );
}

function listTagsOnce({ layer }: Http = noRequests) {
  return Effect.runPromise(
    Effect.result(Effect.flatMap(Registry, (registry) => registry.listTags)).pipe(
      Effect.provide(registryLayerWithoutDependencies.pipe(Layer.provide([layer, filesLayer]))),
      Effect.provideService(
        ConfigProvider.ConfigProvider,
        ConfigProvider.fromEnv({ env: Object.fromEntries(env) }),
      ),
    ),
  );
}

const login = JSON.stringify({ auths: { "ghcr.io": { auth: "dXNlcjp0b2tlbg==" } } });

beforeEach(() => {
  env.clear();
});

test("the saved login is read from the home directory when DOCKER_CONFIG is empty", async () => {
  const home = await tempDirectory("huia-home-");
  await runFiles(FileSystem.FileSystem.use((fs) => fs.makeDirectory(path.join(home, ".docker"))));
  await writeFile(path.join(home, ".docker", "config.json"), login);
  env.set("HOME", home).set("DOCKER_CONFIG", "");

  const http = answerRequests(() => Response.json({ errors: [] }, { status: 401 }));
  await listTagsOnce(http);

  expect(http.sent[0]?.headers.get("authorization")).toBe("Basic dXNlcjp0b2tlbg==");
});

test("a machine with no saved login is told how to log in", async () => {
  await dockerConfig(undefined);

  const result = await listTagsOnce();

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(RegistryError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "NoSavedLogin" });
  expect(Result.isFailure(result) && result.failure.message).toContain("sudo docker login ghcr.io");
});

test("a Docker config that cannot be read reports the file", async () => {
  const directory = await tempDirectory("huia-docker-");
  await runFiles(
    FileSystem.FileSystem.use((fs) => fs.makeDirectory(path.join(directory, "config.json"))),
  );
  env.set("DOCKER_CONFIG", directory);

  const result = await listTagsOnce();

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    operation: "readFile",
    file: path.join(directory, "config.json"),
  });
});

test("a Docker config that is not JSON names the file instead of crashing", async () => {
  await dockerConfig("{ not json");

  const result = await listTagsOnce();

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "ConfigInvalid",
  });
});

test("a login the registry refuses is reported as refused", async () => {
  await dockerConfig(login);

  const http = answerRequests(() => Response.json({ errors: [] }, { status: 401 }));
  const result = await listTagsOnce(http);

  expect(http.sent[0]?.headers.get("authorization")).toBe("Basic dXNlcjp0b2tlbg==");

  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "LoginRefused" });
});

test("a refused login with a plain-text body is still reported as refused", async () => {
  await dockerConfig(login);

  const result = await listTagsOnce(answerRequests(() => new Response("denied", { status: 401 })));

  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "LoginRefused" });
  expect(Result.isFailure(result) && result.failure.message).toContain("sudo docker login ghcr.io");
});

test("a tag list error page that is not JSON is reported with its status", async () => {
  await dockerConfig(login);

  const result = await listTagsOnce(
    registryAnswering(() => new Response("<html>bad gateway</html>", { status: 502 })),
  );

  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "BadStatus" });
  expect(Result.isFailure(result) && result.failure.message).toContain("502");
});

test("a saved login with unsendable characters is reported without being printed", async () => {
  await dockerConfig(JSON.stringify({ auths: { "ghcr.io": { auth: "bad\u0000auth" } } }));

  const result = await listTagsOnce();

  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "ConfigInvalid" });
  expect(Result.isFailure(result) && result.failure.message).not.toContain("bad");
});

test("tags from every page are collected by following the next link", async () => {
  await dockerConfig(login);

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

  const http = answerRequests(({ url }) => {
    const key = url.replace(/\?n=1000$/, "").replace(/\?service=.*$/, "");
    const page = pages.get(key);

    if (!page) throw new Error(`Unexpected request ${url}`);

    return page;
  });

  expect(Result.getOrThrow(await listTagsOnce(http))).toEqual(["v1.0.0", "v1.1.0", "latest"]);
});

test("a tag list answered with an error status reports that status", async () => {
  await dockerConfig(login);

  const result = await listTagsOnce(registryAnswering(() => Response.json({}, { status: 503 })));

  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "BadStatus" });
  expect(Result.isFailure(result) && result.failure.message).toContain("503");
});

function tagPages(link: (url: string) => string | null): Http {
  return registryAnswering(({ url }) => {
    const next = link(url);

    return Response.json({ tags: ["v1.0.0"] }, next ? { headers: { link: next } } : {});
  });
}

test.each([
  ["another host", "https://registry.example/v2/blairlabs/huia/tags/list?last=v1.0.0"],
  ["plain HTTP", "http://ghcr.io/v2/blairlabs/huia/tags/list?last=v1.0.0"],
  ["another port", "https://ghcr.io:8443/v2/blairlabs/huia/tags/list?last=v1.0.0"],
])("a next link to %s is refused without sending the registry token", async (_, next) => {
  await dockerConfig(login);
  const http = tagPages((url) => (url.includes("last=") ? null : `<${next}>; rel="next"`));

  const result = await listTagsOnce(http);

  const pages = http.sent
    .filter(({ url }) => !url.includes("/token"))
    .map(({ headers, url }) => `${headers.get("authorization")} ${url}`);

  expect(pages).toEqual(["Bearer t https://ghcr.io/v2/blairlabs/huia/tags/list?n=1000"]);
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
  await dockerConfig(login);

  const result = await listTagsOnce(tagPages(link));

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "UnexpectedResponse",
  });
  expect(Result.isFailure(result) && result.failure.message).not.toContain("Try again later");
});
