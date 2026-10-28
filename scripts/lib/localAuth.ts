/// <reference types="node" />
// A small OpenID Connect issuer for local development
// (scripts/emulators/localAuth). It stands in for Authentik: its login page
// lists the seeded accounts, and the ID tokens it mints are checked by the same
// Convex `customJwt` provider a real Authentik issuer uses.
//
// Its account list is rebuilt from convex/lib/devSeedFixtures.ts and the users
// already in the local Convex database on every start, with pinned subjects, so
// seeded people line up with `pnpm db:seed` and anyone created at runtime shows
// up in the picker after a restart.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { seedUsers } from "../../convex/lib/devSeedFixtures.ts";
import { ROOT, runConvex, type ConvexTarget } from "./convex.ts";
import type { DevService } from "./devServices.ts";
import { loopbackUrl } from "./urls.ts";

const SEED_FILE = path.join(ROOT, ".dev/local-auth.seed.json");
// Generated on first run and kept, so sessions survive a `pnpm dev` restart.
const KEY_FILE = path.join(ROOT, ".dev/local-auth-signing-key.pem");

/** Port name in .dev-ports.json, shared with the launcher's service entry. */
const SERVICE = "auth";

type LocalUser = {
  subject: string;
  email: string;
  name?: string;
  pictureUrl?: string;
};

type LocalAuthState = {
  /** True once `pnpm db:seed` has written its marker. */
  seeded?: boolean;
  users: LocalUser[];
};

type SeedAccount = {
  subject: string;
  email: string;
  givenName: string;
  familyName: string;
  /** Served by the issuer itself, so it never points at a stale port. */
  picturePath?: string;
};

/** "Olivia Owner" becomes given "Olivia", family "Owner". */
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

/**
 * The users already in the local database. An empty or unreachable deployment
 * just means fixtures only.
 */
async function readLocalUsers(target: ConvexTarget): Promise<LocalAuthState | undefined> {
  if (target.kind !== "local") return undefined;
  try {
    const output = await runConvex(
      target,
      ["run", "devSeed:authAccounts", "--push", "--typecheck", "disable"],
      { quiet: true },
    );
    return JSON.parse(output) as LocalAuthState;
  } catch (err) {
    const reason = err instanceof Error ? err.message.split("\n")[0] : String(err);
    console.warn(`Local auth seed: could not read local users (${reason}); seeding fixtures only.`);
    return undefined;
  }
}

function buildSeed(local: LocalAuthState | undefined): { accounts: SeedAccount[] } {
  const accounts = new Map<string, SeedAccount>();

  // Fixture people are what `pnpm db:seed` writes. Once that marker is present,
  // Convex is the list: someone deleted there must not come back on restart.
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

  // Anyone who has signed in, including people created at runtime.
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

/** The issuer URL, with the trailing slash `jwks` resolves beside. */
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
  viteEnv: (ports) => ({ VITE_LOCAL_AUTH_ISSUER: issuerUrl(ports) }),
  convexEnv: (ports) => ({ LOCAL_AUTH_ISSUER: issuerUrl(ports) }),
  emulatorEnv: {
    vite: { VITE_LOCAL_AUTH_ISSUER: true },
    convex: { LOCAL_AUTH_ISSUER: true },
  },
  links: (ports) => [{ label: "Sign-in picker", url: issuerUrl(ports), localOnly: true }],
};
