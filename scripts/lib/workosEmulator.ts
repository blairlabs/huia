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
import {
  ROOT,
  readConvexTarget,
  readLocalConvexSiteUrl,
  runConvex,
  type ConvexTarget,
} from "./convex.ts";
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
  /** True once `pnpm db:seed` has written its marker. Absent when the read predates that field. */
  seeded?: boolean;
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
 * The emulator rejects two organizations with the same name. The suffix stays
 * in this seed; Convex keeps the name the organisation was given.
 */
function uniqueEmulatorOrganizationName(name: string, used: Set<string>): string {
  let candidate = name;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${name} (${suffix})`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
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
 * anything else to a member. The emulator mints membership ids and will not
 * take the ones Convex stored. Once this process is ready, and before the
 * app is exposed, `syncEmulatorMembershipIds` copies the minted ids back.
 * Removing a member still looks the membership up by organisation and user
 * when the stored id is already gone.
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
  // Fixture seats are what `pnpm db:seed` will write. Once that marker is
  // present, Convex is the list: a membership removed there must not come
  // back on the next emulator start. A failed read still uses the fixtures.
  if (local?.seeded !== true) {
    for (const membership of seedMemberships) {
      addSeat({
        workosOrgId: seedOrgs[membership.org].workosOrgId,
        email: seedUsers[membership.user].email,
        role: roleFor(membership.role),
        status: "active",
      });
    }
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

  const usedOrganizationNames = new Set<string>();
  const seededOrganizations = [...organizations.values()].map((org) => ({
    id: org.id,
    name: uniqueEmulatorOrganizationName(org.name, usedOrganizationNames),
    memberships: [...seats.values()]
      .filter((seat) => seat.workosOrgId === org.id)
      .map(({ email, role, status }) => ({ email, role, status })),
  }));

  const invitations = new Map<string, { email: string; organization_id: string }>();
  if (local?.seeded !== true) {
    for (const invitation of seedInvitations) {
      invitations.set(`${seedOrgs[invitation.org].workosOrgId}:${invitation.email}`, {
        email: invitation.email,
        organization_id: seedOrgs[invitation.org].workosOrgId,
      });
    }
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

const EMULATOR_MEMBERSHIP_STATUSES = ["active", "pending", "inactive"] as const;
type EmulatorMembershipStatus = (typeof EMULATOR_MEMBERSHIP_STATUSES)[number];

// One `statuses` key per value. The emulator also splits a comma-separated
// value, which is what the WorkOS Node SDK sends.
const MEMBERSHIP_STATUS_FILTER = EMULATOR_MEMBERSHIP_STATUSES.map(
  (status) => `statuses=${status}`,
).join("&");

type EmulatorMembershipId = {
  workosOrgId: string;
  workosUserId: string;
  workosMembershipId: string;
  status: EmulatorMembershipStatus;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEmulatorMembershipStatus(value: unknown): value is EmulatorMembershipStatus {
  return EMULATOR_MEMBERSHIP_STATUSES.some((status) => status === value);
}

function parseEmulatorPage(body: unknown): { data: unknown[]; after: string | null } {
  if (!isRecord(body) || !Array.isArray(body.data) || !isRecord(body.list_metadata)) {
    throw new Error("WorkOS Emulate list failed: response was not a page");
  }
  const after = body.list_metadata.after;
  if (after !== null && typeof after !== "string") {
    throw new Error("WorkOS Emulate list failed: response was not a page");
  }
  return { data: body.data, after };
}

function parseOrganizationId(item: unknown): string {
  if (!isRecord(item) || typeof item.id !== "string" || item.id === "") {
    throw new Error("WorkOS Emulate list failed: organization had no id");
  }
  return item.id;
}

function parseEmulatorMembership(item: unknown): EmulatorMembershipId {
  if (
    !isRecord(item) ||
    typeof item.id !== "string" ||
    item.id === "" ||
    typeof item.user_id !== "string" ||
    item.user_id === "" ||
    typeof item.organization_id !== "string" ||
    item.organization_id === "" ||
    !isEmulatorMembershipStatus(item.status)
  ) {
    throw new Error("WorkOS Emulate list failed: membership was missing an id");
  }
  return {
    workosOrgId: item.organization_id,
    workosUserId: item.user_id,
    workosMembershipId: item.id,
    status: item.status,
  };
}

async function emulatorJson(origin: string, pathAndQuery: string): Promise<unknown> {
  const response = await fetch(`${origin}${pathAndQuery}`, {
    headers: { Authorization: `Bearer ${API_KEY}` },
  });
  if (!response.ok) {
    throw new Error(`WorkOS Emulate list failed: ${response.status}`);
  }
  return await response.json();
}

/** Follows `list_metadata.after`. The emulator pages at 100. */
async function listEmulatorPages(origin: string, pathAndQuery: string): Promise<unknown[]> {
  const items: unknown[] = [];
  const seenCursors = new Set<string>();
  let after: string | null = null;
  for (let page = 0; page < 50; page += 1) {
    const joiner = pathAndQuery.includes("?") ? "&" : "?";
    const cursor = after === null ? "" : `${joiner}after=${encodeURIComponent(after)}`;
    const body = parseEmulatorPage(await emulatorJson(origin, `${pathAndQuery}${cursor}`));
    items.push(...body.data);
    if (body.after === null) return items;
    if (seenCursors.has(body.after)) {
      throw new Error("WorkOS Emulate list failed: a page cursor repeated");
    }
    seenCursors.add(body.after);
    after = body.after;
  }
  throw new Error("WorkOS Emulate list failed: the list did not end");
}

async function listEmulatorMembershipIds(origin: string): Promise<EmulatorMembershipId[]> {
  const organizations = await listEmulatorPages(origin, "/organizations?limit=100");
  const memberships: EmulatorMembershipId[] = [];
  for (const organization of organizations) {
    const organizationId = parseOrganizationId(organization);
    const listed = await listEmulatorPages(
      origin,
      `/user_management/organization_memberships?organization_id=${encodeURIComponent(organizationId)}&${MEMBERSHIP_STATUS_FILTER}&limit=100`,
    );
    for (const item of listed) memberships.push(parseEmulatorMembership(item));
  }
  return memberships;
}

function readPatchedCount(output: string): number {
  try {
    const parsed: unknown = JSON.parse(output);
    if (!isRecord(parsed) || typeof parsed.patched !== "number") return 0;
    return parsed.patched;
  } catch {
    return 0;
  }
}

/**
 * Writes the membership ids the emulator minted into the local database.
 * Failure leaves removal working by organisation and user, so dev still starts.
 */
async function syncEmulatorMembershipIds(origin: string): Promise<void> {
  const target = readConvexTarget();
  if (target.kind !== "local") return;
  try {
    const memberships = await listEmulatorMembershipIds(origin);
    if (memberships.length === 0) return;
    const output = await runConvex(
      target,
      [
        "run",
        "devSeed:syncWorkosMembershipIds",
        JSON.stringify({ memberships }),
        "--push",
        "--typecheck",
        "disable",
      ],
      { quiet: true },
    );
    const patched = readPatchedCount(output);
    if (patched > 0) console.log(`WorkOS Emulate: synced ${patched} membership ids.`);
  } catch (err) {
    const reason = err instanceof Error ? err.message.split("\n")[0] : String(err);
    console.warn(
      `WorkOS Emulate: could not sync membership ids (${reason}). Removing a member still looks them up by organisation and user.`,
    );
  }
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
  afterReady: (ports) => syncEmulatorMembershipIds(localUrl(ports.workos)),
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
