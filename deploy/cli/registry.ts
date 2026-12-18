/// <reference types="node" />
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

const REGISTRY = "ghcr.io";
const REPOSITORY = "blairlabs/huia";
const RELEASE_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;
const LOGIN_HINT = `Run: sudo docker login ${REGISTRY} -u <your GitHub username>`;

const dockerConfigSchema = z.object({
  auths: z.record(z.string(), z.object({ auth: z.string().optional() })).default({}),
});

function registryAuth(): string | null {
  const home = process.env.HOME ?? "/root";
  const file = path.join(process.env.DOCKER_CONFIG ?? path.join(home, ".docker"), "config.json");

  if (!existsSync(file)) return null;

  const config = dockerConfigSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));

  return config.success ? (config.data.auths[REGISTRY]?.auth ?? null) : null;
}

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

async function registryToken(): Promise<string> {
  const auth = registryAuth();

  if (!auth) throw new Error(`No saved login for ${REGISTRY}. ${LOGIN_HINT}`);

  const response = await fetch(
    `https://${REGISTRY}/token?service=${REGISTRY}&scope=repository:${REPOSITORY}:pull`,
    { headers: { Authorization: `Basic ${auth}` } },
  );

  if (!response.ok) throw new Error(`${REGISTRY} refused the saved login. ${LOGIN_HINT}`);

  return z.object({ token: z.string() }).parse(await response.json()).token;
}

const tagPageSchema = z.object({ tags: z.array(z.string()).nullable() });

function nextPage(link: string | null): string | null {
  const next = link ? /<([^<>]+)>;\s*rel="next"/.exec(link)?.[1] : undefined;

  return next ? new URL(next, `https://${REGISTRY}`).toString() : null;
}

/** Fetches all image tags for `blairlabs/huia` from GHCR using local Docker credentials. */
export async function listTags(): Promise<string[]> {
  const token = await registryToken();
  const tags: string[] = [];
  let url: string | null = `https://${REGISTRY}/v2/${REPOSITORY}/tags/list?n=1000`;

  while (url) {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });

    if (!response.ok) throw new Error(`${REGISTRY} returned ${response.status} for the tag list.`);

    tags.push(...(tagPageSchema.parse(await response.json()).tags ?? []));
    url = nextPage(response.headers.get("link"));
  }

  return tags;
}
