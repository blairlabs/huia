/// <reference types="node" />
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { seedUsers } from "../../convex/dev/seedFixtures.ts";
import { ROOT, runConvex, type ConvexTarget } from "./convex.ts";
import type { DevService } from "./devServices.ts";
import { isRecord, parseJson } from "./json.ts";
import { loopbackUrl } from "./urls.ts";

const SEED_FILE = path.join(ROOT, ".dev/local-auth.seed.json");

const KEY_FILE = path.join(ROOT, ".dev/local-auth-signing-key.pem");

const SERVICE = "auth";

const LOCAL_BETTER_AUTH_SECRET = "huia-local-development-only-better-auth-secret";

type LocalUser = {
  subject: string;
  email: string;
  name?: string;
  pictureUrl?: string;
};

type LocalAuthState = {
  seeded?: boolean;
  users: LocalUser[];
};

type SeedAccount = {
  subject: string;
  email: string;
  givenName: string;
  familyName: string;
  picturePath?: string;
};

function splitName(name: string | undefined, email: string): [string, string] {
  const trimmed = name?.trim();

  if (trimmed) {
    const [first, ...rest] = trimmed.split(/\s+/);

    return [first, rest.join(" ")];
  }

  return [email.split("@")[0] ?? "Guest", ""];
}

function accountForUser(user: LocalUser): SeedAccount {
  const [givenName, familyName] = splitName(user.name, user.email);

  return {
    subject: user.subject,
    email: user.email,
    givenName,
    familyName,
    picturePath: `/avatars/${encodeURIComponent(user.subject)}`,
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

function parseLocalAuthState(output: string): LocalAuthState | undefined {
  const parsed = parseJson(output);

  if (!isRecord(parsed) || !Array.isArray(parsed.users)) return undefined;

  const users = parsed.users.filter(isLocalUser);

  if (users.length !== parsed.users.length) return undefined;

  return { seeded: parsed.seeded === true, users };
}

async function readLocalUsers(target: ConvexTarget): Promise<LocalAuthState | undefined> {
  if (target.kind !== "local") return undefined;

  try {
    const output = await runConvex(
      target,
      ["run", "dev/seed:authAccounts", "--push", "--typecheck", "disable"],
      { quiet: true },
    );

    return parseLocalAuthState(output);
  } catch (err) {
    const reason = err instanceof Error ? err.message.split("\n")[0] : String(err);
    console.warn(`Local auth seed: could not read local users (${reason}); seeding fixtures only.`);

    return undefined;
  }
}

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
        picturePath: `/avatars/${encodeURIComponent(user.subject)}`,
      });
    }
  }

  for (const user of local?.users ?? []) {
    if (!user.email) continue;
    accounts.set(user.subject, accountForUser(user));
  }

  return { accounts: [...accounts.values()] };
}

function writeSeed(local: LocalAuthState | undefined): void {
  mkdirSync(path.dirname(SEED_FILE), { recursive: true });
  writeFileSync(SEED_FILE, `${JSON.stringify(buildSeed(local), null, 2)}\n`);
}

function issuerUrl(ports: Readonly<Record<string, number>>): string {
  return `${loopbackUrl(ports[SERVICE])}/`;
}

export const localAuthService: DevService = {
  name: SERVICE,
  preferredPort: 4100,
  async prepare(target) {
    writeSeed(await readLocalUsers(target));
  },
  process: (ports) => ({
    command: process.execPath,
    args: [
      path.join(ROOT, "scripts/emulators/localAuth/server.ts"),
      "--port",
      String(ports[SERVICE]),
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
