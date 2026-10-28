/// <reference types="node" />
// WorkOS Emulate (@workos/emulate) stands in for WorkOS against a local
// Convex backend, so AuthKit, the WorkOS Node SDK, and the webhook handler run
// unchanged, just pointed at http://localhost:<port>. Its state is in memory:
// the seed below is rebuilt from convex/lib/devSeedFixtures.ts and the local
// Convex database on every start, with pinned ids so seeded users and orgs
// line up with `pnpm db:seed` and entities created at runtime survive a
// restart.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  seedInvitations,
  seedMemberships,
  seedOrgs,
  seedUsers,
} from "../../convex/lib/devSeedFixtures.ts";
import { ROOT, readLocalConvexSiteUrl, runConvex, type ConvexTarget } from "./convex.ts";
import type { DevService } from "./devServices.ts";
import { localUrl } from "./urls.ts";

// Fixed so tokens, the JWKS, and the Convex auth config stay valid across
// restarts and port changes. The client id is any `client_…` string: the
// emulator serves every well-formed id.
const CLIENT_ID = "client_LECTERNLOCALDEV";
const ISSUER = "http://workos-emulate.localhost";
// The emulator's default key; it authenticates every request.
const API_KEY = "sk_test_default";
const WEBHOOK_SECRET = "whsec_lectern_local_dev";
// DEV-ONLY test fixture, committed on purpose. The emulator signs access tokens
// with it so they survive restarts. Only a local Convex backend (which reads
// the emulator's JWKS) ever trusts it; never use it anywhere real.
const SIGNING_KEY = path.join(import.meta.dirname, "workos-emulate-dev-signing-key.pem");
const SEED_FILE = path.join(ROOT, ".dev/workos-emulate.seed.json");

type LocalWorkosState = {
  users: {
    workosUserId: string;
    email: string;
    firstName?: string;
    lastName?: string;
  }[];
  organizations: { id: string; workosOrgId: string; name: string }[];
  memberships: {
    orgId: string;
    workosUserId: string;
    role: "owner" | "member";
    status: "pending" | "active" | "inactive";
  }[];
};

type Seat = { workosOrgId: string; email: string; role: "admin" | "member"; status: string };

function roleFor(role: "owner" | "member"): "admin" | "member" {
  return role === "owner" ? "admin" : "member";
}

/**
 * The WorkOS-affecting rows already in the local database. Reads them in one
 * `convex run`; an empty or unreachable deployment just means fixtures only.
 */
async function readLocalWorkosState(target: ConvexTarget): Promise<LocalWorkosState | undefined> {
  if (target.kind !== "local") return undefined;
  try {
    const output = await runConvex(
      target,
      ["run", "devSeed:workosSeedState", "--push", "--typecheck", "disable"],
      { quiet: true },
    );
    return JSON.parse(output) as LocalWorkosState;
  } catch (err) {
    const reason = err instanceof Error ? err.message.split("\n")[0] : String(err);
    console.warn(
      `WorkOS Emulate seed: could not read local state (${reason}); seeding fixtures only.`,
    );
    return undefined;
  }
}

/**
 * The emulator seed. Lectern maps the WorkOS `admin` role to an org owner and
 * anything else to a member. Seeded memberships cannot pin ids, so the
 * emulator mints new ones at startup and they differ from the ids Convex
 * stored. The webhook handler matches a membership by org and user when the
 * id misses. Removing a member on a local backend does the same when WorkOS
 * no longer has the stored id.
 */
function buildSeed(local: LocalWorkosState | undefined) {
  const users = new Map<string, Record<string, unknown>>();
  for (const user of Object.values(seedUsers)) {
    users.set(user.workosUserId, {
      id: user.workosUserId,
      email: user.email,
      first_name: user.firstName,
      last_name: user.lastName,
      email_verified: true,
    });
  }
  // An invitation creates its invitee unverified, with a random id; seeding
  // the user first pins the id `pnpm db:seed` mirrors.
  for (const invitation of seedInvitations) {
    if (!users.has(invitation.workosUserId)) {
      users.set(invitation.workosUserId, {
        id: invitation.workosUserId,
        email: invitation.email,
        email_verified: false,
      });
    }
  }
  // Users created at runtime (accepted invitations, sign-ins) keep their ids.
  for (const user of local?.users ?? []) {
    if (!user.email) continue;
    users.set(user.workosUserId, {
      id: user.workosUserId,
      email: user.email,
      first_name: user.firstName,
      last_name: user.lastName,
      email_verified: true,
    });
  }

  const emailsByWorkosUserId = new Map(
    [...users.values()].map((user) => [String(user.id), String(user.email)]),
  );

  const organizations = new Map<string, { id: string; name: string }>();
  for (const org of Object.values(seedOrgs)) {
    organizations.set(org.workosOrgId, { id: org.workosOrgId, name: org.name });
  }
  const workosOrgIdByLocalId = new Map<string, string>();
  for (const org of local?.organizations ?? []) {
    workosOrgIdByLocalId.set(org.id, org.workosOrgId);
    // A `local_` org was never provisioned in WorkOS, so leave it pending.
    if (org.workosOrgId.startsWith("local_")) continue;
    if (!organizations.has(org.workosOrgId)) {
      organizations.set(org.workosOrgId, { id: org.workosOrgId, name: org.name });
    }
  }

  const seats = new Map<string, Seat>();
  const addSeat = (seat: Seat) => {
    seats.set(`${seat.workosOrgId}:${seat.email}`, seat);
  };
  for (const membership of seedMemberships) {
    addSeat({
      workosOrgId: seedOrgs[membership.org].workosOrgId,
      email: seedUsers[membership.user].email,
      role: roleFor(membership.role),
      status: "active",
    });
  }
  // Memberships created at runtime, including pending invitations.
  for (const membership of local?.memberships ?? []) {
    const workosOrgId = workosOrgIdByLocalId.get(membership.orgId);
    const email = emailsByWorkosUserId.get(membership.workosUserId);
    if (!workosOrgId || workosOrgId.startsWith("local_") || !email) continue;
    addSeat({
      workosOrgId,
      email,
      role: roleFor(membership.role),
      status: membership.status,
    });
  }

  const seededOrganizations = [...organizations.values()].map((org) => ({
    ...org,
    memberships: [...seats.values()]
      .filter((seat) => seat.workosOrgId === org.id)
      .map(({ email, role, status }) => ({ email, role, status })),
  }));

  const invitations = new Map<string, { email: string; organization_id: string }>();
  for (const invitation of seedInvitations) {
    invitations.set(`${seedOrgs[invitation.org].workosOrgId}:${invitation.email}`, {
      email: invitation.email,
      organization_id: seedOrgs[invitation.org].workosOrgId,
    });
  }
  for (const seat of seats.values()) {
    if (seat.status !== "pending") continue;
    invitations.set(`${seat.workosOrgId}:${seat.email}`, {
      email: seat.email,
      organization_id: seat.workosOrgId,
    });
  }

  // The launcher creates the local backend before starting emulators.
  const siteUrl = readLocalConvexSiteUrl();
  if (!siteUrl) throw new Error("WorkOS Emulate needs a local Convex backend");
  const webhookEndpoints = [
    {
      endpoint_url: `${siteUrl}/webhooks/workos`,
      secret: WEBHOOK_SECRET,
      events: [],
    },
  ];
  return {
    users: [...users.values()],
    organizations: seededOrganizations,
    invitations: [...invitations.values()],
    webhookEndpoints,
  };
}

function writeSeed(local: LocalWorkosState | undefined): string {
  mkdirSync(path.dirname(SEED_FILE), { recursive: true });
  writeFileSync(SEED_FILE, `${JSON.stringify(buildSeed(local), null, 2)}\n`);
  return SEED_FILE;
}

export const workosEmulatorService: DevService = {
  name: "workos",
  preferredPort: 4100,
  async prepare(target) {
    writeSeed(await readLocalWorkosState(target));
  },
  process: (ports) => ({
    command: path.join(ROOT, "node_modules/.bin/workos-emulate"),
    args: [
      "--port",
      String(ports.workos),
      "--seed",
      SEED_FILE,
      // Login pages that list the seeded accounts, so you pick who to be.
      "--interactive",
      "--signing-key",
      SIGNING_KEY,
      "--issuer",
      ISSUER,
    ],
    env: { NO_UPDATE_NOTIFIER: "1" },
  }),
  readyUrl: (ports) => `${localUrl(ports.workos)}/health`,
  viteEnv: (ports) => ({
    VITE_WORKOS_CLIENT_ID: CLIENT_ID,
    VITE_WORKOS_EMULATOR_URL: localUrl(ports.workos),
  }),
  convexEnv: (ports) => ({
    WORKOS_JWT_ISSUER: `${ISSUER}/user_management/${CLIENT_ID}`,
    WORKOS_API_KEY: API_KEY,
    WORKOS_WEBHOOK_SECRET: WEBHOOK_SECRET,
    WORKOS_EMULATOR_URL: localUrl(ports.workos),
  }),
  emulatorEnv: {
    vite: {
      VITE_WORKOS_CLIENT_ID: CLIENT_ID,
      // Any value: the emulator's origin, whichever port the launcher picks.
      VITE_WORKOS_EMULATOR_URL: true,
    },
    convex: {
      WORKOS_JWT_ISSUER: `${ISSUER}/user_management/${CLIENT_ID}`,
      WORKOS_API_KEY: API_KEY,
      WORKOS_WEBHOOK_SECRET: WEBHOOK_SECRET,
      WORKOS_EMULATOR_URL: true,
    },
  },
};
