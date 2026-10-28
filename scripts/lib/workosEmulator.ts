/// <reference types="node" />
// WorkOS Emulate (@workos/emulate) stands in for WorkOS against a local
// Convex backend, so AuthKit, the WorkOS Node SDK, and the webhook handler run
// unchanged, just pointed at http://localhost:<port>. Its state is in memory:
// the seed below is rebuilt from convex/lib/devSeedFixtures.ts on every start,
// with pinned ids so seeded users and orgs line up with `pnpm db:seed`.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  seedInvitations,
  seedMemberships,
  seedOrgs,
  seedUsers,
} from "../../convex/lib/devSeedFixtures.ts";
import { ROOT, readLocalConvexSiteUrl } from "./convex.ts";
import type { DevService } from "./devServices.ts";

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

const emulatorUrl = (port: number) => `http://localhost:${port}`;

/**
 * The emulator seed. Lectern maps the WorkOS `admin` role to an org owner and
 * anything else to a member. Seeded memberships cannot pin ids, so the
 * emulator's membership ids differ from the ones `pnpm db:seed` writes; the
 * webhook handler matches memberships by org and user as a fallback.
 */
function buildSeed() {
  const members = Object.values(seedUsers).map((user) => ({
    id: user.workosUserId,
    email: user.email,
    first_name: user.firstName,
    last_name: user.lastName,
    email_verified: true,
  }));
  // An invitation creates its invitee unverified, with a random id; seeding
  // the user first pins the id `pnpm db:seed` mirrors.
  const invitees = seedInvitations.map((invitation) => ({
    id: invitation.workosUserId,
    email: invitation.email,
    email_verified: false,
  }));
  const users = [...members, ...invitees];
  const organizations = Object.entries(seedOrgs).map(([key, org]) => ({
    id: org.workosOrgId,
    name: org.name,
    memberships: seedMemberships
      .filter((membership) => membership.org === key)
      .map((membership) => ({
        email: seedUsers[membership.user].email,
        role: membership.role === "owner" ? "admin" : "member",
        status: "active",
      })),
  }));
  const invitations = seedInvitations.map((invitation) => ({
    email: invitation.email,
    organization_id: seedOrgs[invitation.org].workosOrgId,
  }));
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
  return { users, organizations, invitations, webhookEndpoints };
}

function writeSeed(): string {
  mkdirSync(path.dirname(SEED_FILE), { recursive: true });
  writeFileSync(SEED_FILE, `${JSON.stringify(buildSeed(), null, 2)}\n`);
  return SEED_FILE;
}

export const workosEmulatorService: DevService = {
  name: "workos",
  preferredPort: 4100,
  process: (ports) => ({
    command: path.join(ROOT, "node_modules/.bin/workos-emulate"),
    args: [
      "--port",
      String(ports.workos),
      "--seed",
      writeSeed(),
      // Login pages that list the seeded accounts, so you pick who to be.
      "--interactive",
      "--signing-key",
      SIGNING_KEY,
      "--issuer",
      ISSUER,
    ],
    env: { NO_UPDATE_NOTIFIER: "1" },
  }),
  readyUrl: (ports) => `${emulatorUrl(ports.workos)}/health`,
  viteEnv: (ports) => ({
    VITE_WORKOS_CLIENT_ID: CLIENT_ID,
    VITE_WORKOS_EMULATOR_URL: emulatorUrl(ports.workos),
  }),
  convexEnv: (ports) => ({
    WORKOS_JWT_ISSUER: `${ISSUER}/user_management/${CLIENT_ID}`,
    WORKOS_API_KEY: API_KEY,
    WORKOS_WEBHOOK_SECRET: WEBHOOK_SECRET,
    WORKOS_EMULATOR_URL: emulatorUrl(ports.workos),
  }),
};
