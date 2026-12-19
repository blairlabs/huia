/// <reference types="node" />
import { readFileSync, writeFileSync } from "node:fs";
import { Result } from "effect";
import { z } from "zod";
import type { CommandError } from "./errors.ts";
import { IMAGE, RELEASE_FILE } from "./paths.ts";
import { runChecked } from "./run.ts";

/** Pinned release identifier pairing the tag name with its full `tag@digest` or `tag` reference. */
export type Release = { tag: string; ref: string };

/** Parses a release string (`tag` or `tag@digest`) into its `tag` and trimmed `ref`. */
export function parseRelease(text: string): Release {
  const ref = text.trim();

  return { tag: ref.split("@")[0], ref };
}

/** Reads and parses the active release from `RELEASE_FILE`. */
export function readRelease(): Release {
  return parseRelease(readFileSync(RELEASE_FILE, "utf8"));
}

/** Persists `release.ref` to `RELEASE_FILE` with mode `0o600`. */
export function writeRelease(release: Release): void {
  writeFileSync(RELEASE_FILE, `${release.ref}\n`, { mode: 0o600 });
}

/** Formats the full container image reference for `release` under `IMAGE`. */
export function imageOf(release: Release): string {
  return `${IMAGE}:${release.ref}`;
}

/**
 * Pulls `IMAGE:tag` with Docker and returns a `Release` pinned to its `RepoDigests` digest.
 *
 * @returns The release pinned by digest, or `CommandError` when `docker pull` or `docker image inspect` cannot run or fails.
 * @throws {SyntaxError} When `docker image inspect` prints invalid JSON.
 * @throws {z.ZodError} When the inspected digests are not a string array.
 * @throws {Error} When the pulled image has no digest.
 */
export async function pullRelease(tag: string): Promise<Result.Result<Release, CommandError>> {
  const pulled = await runChecked("docker", ["pull", `${IMAGE}:${tag}`]);

  if (Result.isFailure(pulled)) return Result.fail(pulled.failure);

  const inspected = await runChecked(
    "docker",
    ["image", "inspect", "--format", "{{json .RepoDigests}}", `${IMAGE}:${tag}`],
    { capture: true },
  );

  if (Result.isFailure(inspected)) return Result.fail(inspected.failure);

  const pinned = z
    .array(z.string())
    .parse(JSON.parse(inspected.success.stdout))
    .find((digest) => digest.startsWith(`${IMAGE}@`));

  if (!pinned) throw new Error(`Could not find the digest of ${IMAGE}:${tag}.`);

  return Result.succeed({ tag, ref: `${tag}@${pinned.slice(IMAGE.length + 1)}` });
}
