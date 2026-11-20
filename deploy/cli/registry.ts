/// <reference types="node" />
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

const REGISTRY = "ghcr.io";
const REPOSITORY = "blairlabs/huia";
const RELEASE_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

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

export function compareReleases(a: string, b: string): number {
  const left = releaseParts(a) ?? [];
  const right = releaseParts(b) ?? [];

  for (let index = 0; index < 3; index += 1) {
    const difference = (left[index] ?? -1) - (right[index] ?? -1);

    if (difference !== 0) return difference;
  }

  return 0;
}

export function newestRelease(tags: readonly string[]): string | null {
  const releases = tags.filter((tag) => RELEASE_TAG.test(tag));

  return releases.toSorted(compareReleases).at(-1) ?? null;
}

export async function listTags(): Promise<string[]> {
  const auth = registryAuth();

  if (!auth) {
    throw new Error(
      `No saved login for ${REGISTRY}. Run: sudo docker login ${REGISTRY} -u <your GitHub username>`,
    );
  }

  const tokenResponse = await fetch(
    `https://${REGISTRY}/token?service=${REGISTRY}&scope=repository:${REPOSITORY}:pull`,
    { headers: { Authorization: `Basic ${auth}` } },
  );

  const { token } = z.object({ token: z.string() }).parse(await tokenResponse.json());

  const tagsResponse = await fetch(`https://${REGISTRY}/v2/${REPOSITORY}/tags/list?n=1000`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  return (
    z.object({ tags: z.array(z.string()).nullable() }).parse(await tagsResponse.json()).tags ?? []
  );
}
