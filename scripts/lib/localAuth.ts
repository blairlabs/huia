/// <reference types="node" />
import path from "node:path";
import { Console, Data, Effect, FileSystem, Result } from "effect";
import { seedUsers } from "../../convex/dev/seedFixtures.ts";
import { parseJson } from "../../shared/json.ts";
import { ROOT } from "./convex.ts";
import type { ConvexTarget } from "./convex.ts";
import { ConvexCli } from "./convexCli.ts";
import type { DevService } from "./devServices.ts";
import { portOf } from "./ports.ts";
import type { Ports } from "./ports.ts";
import { failWithErrno } from "./errno.ts";
import { isRecord } from "./json.ts";
import { loopbackUrl } from "./urls.ts";

const SEED_FILE = path.join(ROOT, ".dev/local-auth.seed.json");

const KEY_FILE = path.join(ROOT, ".dev/local-auth-signing-key.pem");

const SERVICE = "auth";

const LOCAL_BETTER_AUTH_SECRET = "huia-local-development-only-better-auth-secret";

/** Failure returned when local users cannot be read from Convex or the emulator seed file cannot be written. */
export class LocalAuthSeedError extends Data.TaggedError("LocalAuthSeedError")<{
  readonly operation: "readLocalUsers" | "writeSeed";
  readonly reason: "ConvexRunFailed" | "InvalidOutput" | "WriteFailed";
  readonly message: string;
  readonly cause?: unknown;
}> {}

type LocalUser = {
  subject: string;
  email: string;
  name?: string;
  pictureUrl?: string;
};

/** Users returned by `dev/seed:authAccounts`, with `seeded` set once fixtures were already seeded. */
export type LocalAuthState = {
  seeded?: boolean;
  users: LocalUser[];
};

type SeedAccount = {
  subject: string;
  email: string;
  givenName: string;
  familyName: string;
};

function splitName(name: string | undefined, email: string): [string, string] {
  const [first, ...rest] = name?.trim().split(/\s+/) ?? [];

  if (first) return [first, rest.join(" ")];

  return [email.split("@")[0] ?? "Guest", ""];
}

function accountForUser(user: LocalUser): SeedAccount {
  const [givenName, familyName] = splitName(user.name, user.email);

  return {
    subject: user.subject,
    email: user.email,
    givenName,
    familyName,
  };
}

function isLocalUser(value: unknown): value is LocalUser {
  if (!isRecord(value)) return false;

  return (
    typeof value.subject === "string" &&
    typeof value.email === "string" &&
    (value.name === undefined || typeof value.name === "string") &&
    (value.pictureUrl === undefined || typeof value.pictureUrl === "string")
  );
}

function invalidUsersList(): LocalAuthSeedError {
  return new LocalAuthSeedError({
    operation: "readLocalUsers",
    reason: "InvalidOutput",
    message:
      "The local users output is missing a valid users list. Check that dev/seed:authAccounts returns { users: [...] }.",
  });
}

/**
 * Parse the JSON printed by `dev/seed:authAccounts`.
 *
 * @returns The seeded flag and users, or `LocalAuthSeedError` when the output is not JSON or lacks a valid users list.
 */
export function parseLocalAuthState(
  output: string,
): Result.Result<LocalAuthState, LocalAuthSeedError> {
  const parsed = parseJson(output);

  if (Result.isFailure(parsed)) {
    return Result.fail(
      new LocalAuthSeedError({
        operation: "readLocalUsers",
        reason: "InvalidOutput",
        message:
          "The local users output is not valid JSON. Check that dev/seed:authAccounts runs on its own.",
        cause: parsed.failure,
      }),
    );
  }

  const state = parsed.success;

  if (!isRecord(state) || !Array.isArray(state.users)) return Result.fail(invalidUsersList());
  const users = state.users.filter(isLocalUser);

  if (users.length !== state.users.length) return Result.fail(invalidUsersList());

  return Result.succeed({ seeded: state.seeded === true, users });
}

/**
 * Read the local users and seeded flag from the local Convex backend.
 *
 * @returns The users, `undefined` for a non-local target, or `LocalAuthSeedError` when the Convex run fails or prints an unexpected shape.
 */
const readLocalUsers = Effect.fnUntraced(function* (target: ConvexTarget) {
  if (target.kind !== "local") return undefined;
  const convex = yield* ConvexCli;

  const output = yield* convex
    .run(target, ["run", "dev/seed:authAccounts", "--push", "--typecheck", "disable"], {
      quiet: true,
    })
    .pipe(
      Effect.catchTag("ConvexCommandError", (cause) =>
        Effect.fail(
          new LocalAuthSeedError({
            operation: "readLocalUsers",
            reason: "ConvexRunFailed",
            message: `Local users could not be read from the local Convex backend (${cause.message.split("\n")[0]}). Restart pnpm dev once the backend is healthy to include them.`,
            cause,
          }),
        ),
      ),
    );

  return yield* Effect.fromResult(parseLocalAuthState(output));
});

function buildSeed(local: LocalAuthState | undefined) {
  const accounts = new Map<string, SeedAccount>();

  if (local?.seeded !== true) {
    for (const user of Object.values(seedUsers)) {
      const [givenName, familyName] = [user.firstName, user.lastName];
      accounts.set(user.subject, {
        subject: user.subject,
        email: user.email,
        givenName,
        familyName,
      });
    }
  }

  for (const user of local?.users ?? []) {
    if (!user.email) continue;
    accounts.set(user.subject, accountForUser(user));
  }

  return { accounts: [...accounts.values()] };
}

/**
 * Write the emulator seed file for `local` users, or for fixtures only when `local` is `undefined`.
 *
 * @returns Nothing on success, or `LocalAuthSeedError` when the seed file cannot be written.
 */
const writeSeed = Effect.fnUntraced(function* (local: LocalAuthState | undefined) {
  const fs = yield* FileSystem.FileSystem;

  yield* fs.makeDirectory(path.dirname(SEED_FILE), { recursive: true }).pipe(
    Effect.andThen(fs.writeFileString(SEED_FILE, `${JSON.stringify(buildSeed(local), null, 2)}\n`)),
    Effect.catchTag(
      "PlatformError",
      failWithErrno(
        ({ errorCode, cause }) =>
          new LocalAuthSeedError({
            operation: "writeSeed",
            reason: "WriteFailed",
            message: `The local auth seed at ${SEED_FILE} could not be written (${errorCode ?? "unknown error"}). Fix the directory permissions and retry.`,
            cause,
          }),
      ),
    ),
  );
});

function issuerUrl(ports: Ports): string {
  return `${loopbackUrl(portOf(ports, SERVICE))}/`;
}

/** Dev service definition for the local auth emulator, seeding local and fixture accounts before start. */
export const localAuthService: DevService = {
  name: SERVICE,
  preferredPort: 4100,
  prepare: Effect.fn("localAuthService.prepare")(function* (target: ConvexTarget) {
    const local = yield* readLocalUsers(target).pipe(
      Effect.catchTag("LocalAuthSeedError", (failure) =>
        Effect.as(
          Console.warn(`Local auth seed: seeding fixtures only for now. ${failure.message}`),
          undefined,
        ),
      ),
    );

    yield* writeSeed(local);
  }),
  process: (ports) => ({
    command: process.execPath,
    args: [
      path.join(ROOT, "scripts/emulators/localAuth/server.ts"),
      "--port",
      String(portOf(ports, SERVICE)),
      "--issuer",
      issuerUrl(ports),
      "--seed",
      SEED_FILE,
      "--key",
      KEY_FILE,
    ],
    env: { NO_UPDATE_NOTIFIER: "1" },
  }),
  readyUrl: (ports) => `${issuerUrl(ports)}health`,
  convexEnv: (ports) => ({
    LOCAL_AUTH_ISSUER: issuerUrl(ports),
    BETTER_AUTH_SECRET: LOCAL_BETTER_AUTH_SECRET,
  }),
  emulatorEnv: {
    convex: { LOCAL_AUTH_ISSUER: true, BETTER_AUTH_SECRET: LOCAL_BETTER_AUTH_SECRET },
  },
  links: (ports) => [{ label: "Sign-in picker", url: issuerUrl(ports), localOnly: true }],
};
