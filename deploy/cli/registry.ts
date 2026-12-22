/// <reference types="node" />
import { BunServices } from "@effect/platform-bun";
import { Config, Context, Effect, FileSystem, Layer, Option, Path, Redacted, Result } from "effect";
import type { HttpClient } from "effect/http";
import { HttpClientRequest } from "effect/http";
import { z } from "zod";
import { outboundHttpClientLayer } from "../../convex/lib/outboundHttp.ts";
import { parseJson } from "../../shared/json.ts";
import { RegistryError, failFileAccess } from "./errors.ts";
import type { FileAccessError, HttpRequestError } from "./errors.ts";
import { fetchJson, isHeaderSafeCredential } from "./http.ts";
import type { JsonResponse } from "./http.ts";

const REGISTRY = "ghcr.io";
const REPOSITORY = "blairlabs/huia";
const RELEASE_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;
const LOGIN_HINT = `Run: sudo docker login ${REGISTRY} -u <your GitHub username>`;

const NAMED_RELEASE_HINT =
  "To update anyway, name the release: sudo huia update vMAJOR.MINOR.PATCH";

const dockerConfigSchema = z.object({
  auths: z.record(z.string(), z.object({ auth: z.string().optional() })).default({}),
});

const readDockerEnv = Config.all({
  home: Config.String("HOME").pipe(Config.withDefault("/root")),
  dockerConfig: Config.option(Config.String("DOCKER_CONFIG")),
}).pipe(Effect.catchTag("ConfigError", Effect.die));

const readRegistryAuth = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { home, dockerConfig } = yield* readDockerEnv;

  const file = path.join(
    Option.getOrElse(dockerConfig, () => path.join(home, ".docker")),
    "config.json",
  );

  const text = yield* fs.readFileString(file).pipe(
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(null)),
    Effect.catchTag("PlatformError", failFileAccess("readFile", file)),
  );

  if (text === null) return null;

  const json = parseJson(text);

  if (Result.isFailure(json)) {
    return yield* new RegistryError({
      operation: "readLogin",
      reason: "ConfigInvalid",
      message: `${file} is not valid JSON, so the saved ${REGISTRY} login cannot be read. ${LOGIN_HINT}`,
    });
  }

  const config = dockerConfigSchema.safeParse(json.success);

  const auth = config.success ? config.data.auths[REGISTRY]?.auth : undefined;

  return auth ? Redacted.make(auth) : null;
});

function releaseParts(tag: string): number[] | null {
  const match = RELEASE_TAG.exec(tag);

  return match ? match.slice(1).map(Number) : null;
}

/** Compares two `vMAJOR.MINOR.PATCH` release tags numerically, ordering invalid tags before valid ones. */
export function compareReleases(a: string, b: string): number {
  const left = releaseParts(a) ?? [];
  const right = releaseParts(b) ?? [];

  for (let index = 0; index < 3; index += 1) {
    const difference = (left[index] ?? -1) - (right[index] ?? -1);

    if (difference !== 0) return difference;
  }

  return 0;
}

/** Returns the highest `vMAJOR.MINOR.PATCH` tag in `tags` strictly newer than `current`, or `null`. */
export function newerRelease(tags: readonly string[], current: string): string | null {
  const newest = tags
    .filter((tag) => RELEASE_TAG.test(tag))
    .toSorted(compareReleases)
    .at(-1);

  return newest && compareReleases(newest, current) > 0 ? newest : null;
}

const tokenSchema = z.object({ token: z.string() });

function registryFailure(
  operation: RegistryError["operation"],
  reason: RegistryError["reason"],
  message: string,
): RegistryError {
  return new RegistryError({ operation, reason, message });
}

const requestToken = Effect.fn(function* (auth: Redacted.Redacted | null) {
  if (!auth) {
    return yield* registryFailure(
      "readLogin",
      "NoSavedLogin",
      `No saved login for ${REGISTRY}. ${LOGIN_HINT}`,
    );
  }

  if (!isHeaderSafeCredential(auth)) {
    return yield* registryFailure(
      "readLogin",
      "ConfigInvalid",
      `The saved ${REGISTRY} login has characters that cannot be sent. ${LOGIN_HINT}`,
    );
  }

  const response = yield* fetchJson(
    HttpClientRequest.get(
      `https://${REGISTRY}/token?service=${REGISTRY}&scope=repository:${REPOSITORY}:pull`,
    ).pipe(HttpClientRequest.setHeader("Authorization", `Basic ${Redacted.value(auth)}`)),
  );

  if (!response.ok) {
    return yield* registryFailure(
      "requestToken",
      "LoginRefused",
      `${REGISTRY} refused the saved login. ${LOGIN_HINT}`,
    );
  }

  const token = tokenSchema.safeParse(response.body);

  if (!token.success) {
    return yield* registryFailure(
      "requestToken",
      "UnexpectedResponse",
      `${REGISTRY} answered the login request with something Huia does not understand. Try again later.`,
    );
  }

  return Redacted.make(token.data.token);
});

const tagPageSchema = z.object({ tags: z.array(z.string()).nullable() });

function nextPage(link: string | undefined): Result.Result<string | null, RegistryError> {
  const next = link ? /<([^<>]+)>;\s*rel="next"/.exec(link)?.[1] : undefined;

  if (!next) return Result.succeed(null);

  if (URL.canParse(next, `https://${REGISTRY}`)) {
    const url = new URL(next, `https://${REGISTRY}`);

    if (url.origin === `https://${REGISTRY}`) return Result.succeed(url.toString());

    return Result.fail(
      registryFailure(
        "listTags",
        "UnexpectedResponse",
        `${REGISTRY} linked the next page of tags to ${url.origin}, so Huia did not follow it or send the ${REGISTRY} login there. ${NAMED_RELEASE_HINT}`,
      ),
    );
  }

  return Result.fail(
    registryFailure(
      "listTags",
      "UnexpectedResponse",
      `${REGISTRY} sent a next-page link Huia cannot follow. Try again later.`,
    ),
  );
}

const readTags = Effect.fn(function* (token: Redacted.Redacted) {
  const tags: string[] = [];
  const visited = new Set<string>();
  let url: string | null = `https://${REGISTRY}/v2/${REPOSITORY}/tags/list?n=1000`;

  while (url) {
    if (visited.has(url)) {
      return yield* registryFailure(
        "listTags",
        "UnexpectedResponse",
        `${REGISTRY} linked the tag list back to a page Huia had already read, so Huia stopped reading it. ${NAMED_RELEASE_HINT}`,
      );
    }

    visited.add(url);

    const response: JsonResponse = yield* fetchJson(
      HttpClientRequest.get(url).pipe(HttpClientRequest.bearerToken(token)),
    );

    if (!response.ok) {
      return yield* registryFailure(
        "listTags",
        "BadStatus",
        `${REGISTRY} returned ${response.status} for the tag list. Try again later.`,
      );
    }

    const page = tagPageSchema.safeParse(response.body);

    if (!page.success) {
      return yield* registryFailure(
        "listTags",
        "UnexpectedResponse",
        `${REGISTRY} sent a tag list Huia does not understand. Try again later.`,
      );
    }

    tags.push(...(page.data.tags ?? []));
    url = yield* Effect.fromResult(nextPage(response.headers.link));
  }

  return tags;
});

/** The container registry that publishes Huia's releases (GHCR). */
export interface IRegistry {
  /**
   * Fetches all image tags for `blairlabs/huia` from GHCR using local Docker credentials.
   *
   * @returns The tags, `RegistryError` when no usable login is saved, GHCR refuses or garbles a request, or a next-page link leaves `https://ghcr.io` or repeats a page, `FileAccessError` when the Docker config cannot be read, or `HttpRequestError` when GHCR cannot be reached or its answer is too large or a 2xx that is not JSON.
   */
  readonly listTags: Effect.Effect<
    readonly string[],
    RegistryError | FileAccessError | HttpRequestError
  >;
}

/** Effect service wrapping GHCR for the deploy CLI. */
export class Registry extends Context.Service<Registry, IRegistry>()("huia/Registry") {}

/** Builds the `Registry` service, which reads the saved Docker login on each call. */
export const makeRegistry = Effect.gen(function* () {
  const context = yield* Effect.context<
    HttpClient.HttpClient | FileSystem.FileSystem | Path.Path
  >();

  return Registry.of({
    listTags: Effect.gen(function* () {
      return yield* readTags(yield* requestToken(yield* readRegistryAuth));
    }).pipe(Effect.withSpan("Registry.listTags"), Effect.provide(context)),
  });
});

/** `Registry` Layer built by `makeRegistry`; it needs an `HttpClient`, `FileSystem` and `Path`. */
export const registryLayerWithoutDependencies = Layer.effect(Registry, makeRegistry);

/** Production `Registry` Layer on the outbound `HttpClient` and Bun's file system. */
export const registryLayer = registryLayerWithoutDependencies.pipe(
  Layer.provide([outboundHttpClientLayer, BunServices.layer]),
);

/** `Registry` Layer with no network that publishes `v1.0.0`, `v1.1.0` and a development tag. */
export const registryTestLayer = Layer.succeed(Registry, {
  listTags: Effect.succeed(["v1.0.0", "v1.1.0", "sha-0000000"]),
});
