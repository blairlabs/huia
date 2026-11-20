/// <reference types="node" />
import { readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { IMAGE, RELEASE_FILE } from "./paths.ts";
import { runOrThrow } from "./run.ts";

export type Release = { tag: string; ref: string };

export function parseRelease(text: string): Release {
  const ref = text.trim();

  return { tag: ref.split("@")[0], ref };
}

export function readRelease(): Release {
  return parseRelease(readFileSync(RELEASE_FILE, "utf8"));
}

export function writeRelease(release: Release): void {
  writeFileSync(RELEASE_FILE, `${release.ref}\n`, { mode: 0o600 });
}

export function imageOf(release: Release): string {
  return `${IMAGE}:${release.ref}`;
}

export async function pullRelease(tag: string): Promise<Release> {
  await runOrThrow("docker", ["pull", `${IMAGE}:${tag}`]);

  const inspected = await runOrThrow(
    "docker",
    ["image", "inspect", "--format", "{{json .RepoDigests}}", `${IMAGE}:${tag}`],
    { capture: true },
  );

  const pinned = z
    .array(z.string())
    .parse(JSON.parse(inspected.stdout))
    .find((digest) => digest.startsWith(`${IMAGE}@`));

  if (!pinned) throw new Error(`Could not find the digest of ${IMAGE}:${tag}.`);

  return { tag, ref: `${tag}@${pinned.slice(IMAGE.length + 1)}` };
}
