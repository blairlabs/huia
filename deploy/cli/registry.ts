/// <reference types="node" />
import { Effect, FileSystem, Path, Result } from "effect";
import { z } from "zod";
import { parseJson } from "../../shared/json.ts";
import { RegistryError, failFileAccess } from "./errors.ts";
import type { HttpRequestError } from "./errors.ts";
import { fetchJson, isHeaderSafeCredential } from "./http.ts";
import { liftAsyncResult } from "./lift.ts";

const REGISTRY = "ghcr.io";
const REPOSITORY = "blairlabs/huia";
const RELEASE_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;
const LOGIN_HINT = `Run: sudo docker login ${REGISTRY} -u <your GitHub username>`;

const NAMED_RELEASE_HINT =
  "To update anyway, name the release: sudo huia update vMAJOR.MINOR.PATCH";

const dockerConfigSchema = z.object({
  auths: z.record(z.string(), z.object({ auth: z.string().optional() })).default({}),
});

type RegistryFailure = RegistryError | HttpRequestError;

const readRegistryAuth = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = process.env.HOME ?? "/root";
  const file = path.join(process.env.DOCKER_CONFIG ?? path.join(home, ".docker"), "config.json");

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

  return config.success ? (config.data.auths[REGISTRY]?.auth ?? null) : null;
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

async function registryToken(auth: string | null): Promise<Result.Result<string, RegistryFailure>> {
  if (!auth) {
    return Result.fail(
      registryFailure("readLogin", "NoSavedLogin", `No saved login for ${REGISTRY}. ${LOGIN_HINT}`),
    );
  }

  if (!isHeaderSafeCredential(auth)) {
    return Result.fail(
      registryFailure(
        "readLogin",
        "ConfigInvalid",
        `The saved ${REGISTRY} login has characters that cannot be sent. ${LOGIN_HINT}`,
      ),
    );
  }

  const response = await fetchJson(
    `https://${REGISTRY}/token?service=${REGISTRY}&scope=repository:${REPOSITORY}:pull`,
    { headers: { Authorization: `Basic ${auth}` } },
  );

  if (Result.isFailure(response)) return Result.fail(response.failure);

  if (!response.success.ok) {
    return Result.fail(
      registryFailure(
        "requestToken",
        "LoginRefused",
        `${REGISTRY} refused the saved login. ${LOGIN_HINT}`,
      ),
    );
  }

  const token = tokenSchema.safeParse(response.success.body);

  return token.success
    ? Result.succeed(token.data.token)
    : Result.fail(
        registryFailure(
          "requestToken",
          "UnexpectedResponse",
          `${REGISTRY} answered the login request with something Huia does not understand. Try again later.`,
        ),
      );
}

const tagPageSchema = z.object({ tags: z.array(z.string()).nullable() });

function nextPage(link: string | null): Result.Result<string | null, RegistryError> {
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

async function listTagsResult(
  auth: string | null,
): Promise<Result.Result<string[], RegistryFailure>> {
  const token = await registryToken(auth);

  if (Result.isFailure(token)) return Result.fail(token.failure);

  const tags: string[] = [];
  const visited = new Set<string>();
  let url: string | null = `https://${REGISTRY}/v2/${REPOSITORY}/tags/list?n=1000`;

  while (url) {
    if (visited.has(url)) {
      return Result.fail(
        registryFailure(
          "listTags",
          "UnexpectedResponse",
          `${REGISTRY} linked the tag list back to a page Huia had already read, so Huia stopped reading it. ${NAMED_RELEASE_HINT}`,
        ),
      );
    }

    visited.add(url);

    const response = await fetchJson(url, {
      headers: { Authorization: `Bearer ${token.success}` },
    });

    if (Result.isFailure(response)) return Result.fail(response.failure);

    if (!response.success.ok) {
      return Result.fail(
        registryFailure(
          "listTags",
          "BadStatus",
          `${REGISTRY} returned ${response.success.status} for the tag list. Try again later.`,
        ),
      );
    }

    const page = tagPageSchema.safeParse(response.success.body);

    if (!page.success) {
      return Result.fail(
        registryFailure(
          "listTags",
          "UnexpectedResponse",
          `${REGISTRY} sent a tag list Huia does not understand. Try again later.`,
        ),
      );
    }

    tags.push(...(page.data.tags ?? []));

    const next = nextPage(response.success.headers.get("link"));

    if (Result.isFailure(next)) return Result.fail(next.failure);

    url = next.success;
  }

  return Result.succeed(tags);
}

const listTagsWith = liftAsyncResult(listTagsResult);

/**
 * Fetches all image tags for `blairlabs/huia` from GHCR using local Docker credentials.
 *
 * @returns The tags, `RegistryError` when no usable login is saved, GHCR refuses or garbles a request, or a next-page link leaves `https://ghcr.io` or repeats a page, `FileAccessError` when the Docker config cannot be read, or `HttpRequestError` when GHCR cannot be reached.
 */
export const listTags = Effect.fn(function* () {
  return yield* listTagsWith(yield* readRegistryAuth);
});
