/// <reference types="node" />
import { Result } from "effect";
import { z } from "zod";
import { ReleaseError } from "./errors.ts";
import type { CommandError, CommandOutputError, FileAccessError } from "./errors.ts";
import { readTextFile, writeTextFile } from "./files.ts";
import { IMAGE, RELEASE_FILE } from "./paths.ts";
import { parseCommandOutput, runChecked } from "./run.ts";
import { liftAsyncResult, liftResult } from "./lift.ts";

/** Pinned release identifier pairing the tag name with its full `tag@digest` or `tag` reference. */
export type Release = { tag: string; ref: string };

/** Parses a release string (`tag` or `tag@digest`) into its `tag` and trimmed `ref`. */
export function parseRelease(text: string): Release {
  const ref = text.trim();

  return { tag: ref.split("@")[0], ref };
}

function readReleaseResult(): Result.Result<Release, ReleaseError | FileAccessError> {
  return Result.flatMap(readTextFile(RELEASE_FILE), (text) =>
    text === undefined
      ? Result.fail(
          new ReleaseError({
            operation: "readRelease",
            reason: "NotRecorded",
            message: `No release is recorded in ${RELEASE_FILE}. Run the Huia installer again.`,
          }),
        )
      : Result.succeed(parseRelease(text)),
  );
}

function writeReleaseResult(release: Release): Result.Result<void, FileAccessError> {
  return writeTextFile(RELEASE_FILE, `${release.ref}\n`, 0o600);
}

/** Formats the full container image reference for `release` under `IMAGE`. */
export function imageOf(release: Release): string {
  return `${IMAGE}:${release.ref}`;
}

async function pullReleaseResult(
  tag: string,
): Promise<Result.Result<Release, CommandError | CommandOutputError | ReleaseError>> {
  const pulled = await runChecked("docker", ["pull", `${IMAGE}:${tag}`]);

  if (Result.isFailure(pulled)) return Result.fail(pulled.failure);

  const inspected = await runChecked(
    "docker",
    ["image", "inspect", "--format", "{{json .RepoDigests}}", `${IMAGE}:${tag}`],
    { capture: true },
  );

  if (Result.isFailure(inspected)) return Result.fail(inspected.failure);

  const digests = parseCommandOutput(
    "pullRelease",
    "docker image inspect",
    inspected.success.stdout,
    z.array(z.string()),
    "Check that Docker is working, then run the command again.",
  );

  if (Result.isFailure(digests)) return Result.fail(digests.failure);

  const pinned = digests.success.find((digest) => digest.startsWith(`${IMAGE}@`));

  if (!pinned) {
    return Result.fail(
      new ReleaseError({
        operation: "pullRelease",
        reason: "DigestMissing",
        message: `Could not find the digest of ${IMAGE}:${tag}. Remove the local image with docker image rm ${IMAGE}:${tag}, then run the command again.`,
      }),
    );
  }

  return Result.succeed({ tag, ref: `${tag}@${pinned.slice(IMAGE.length + 1)}` });
}

/**
 * Reads and parses the active release from `RELEASE_FILE`.
 *
 * @returns The active release, `ReleaseError` when no release is recorded, or `FileAccessError` when the file cannot be read.
 */
export const readRelease = liftResult(readReleaseResult);

/**
 * Persists `release.ref` to `RELEASE_FILE` with mode `0o600`.
 *
 * @returns Nothing on success, or `FileAccessError` when `RELEASE_FILE` cannot be written.
 */
export const writeRelease = liftResult(writeReleaseResult);

/**
 * Pulls `IMAGE:tag` with Docker and returns a `Release` pinned to its `RepoDigests` digest.
 *
 * @returns The release pinned by digest, `CommandError` when `docker pull` or `docker image inspect` cannot run or fails, `CommandOutputError` when the inspected digests are not a string array, or `ReleaseError` when the pulled image has no digest.
 */
export const pullRelease = liftAsyncResult(pullReleaseResult);
