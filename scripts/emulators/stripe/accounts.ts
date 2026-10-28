// Connect with Accounts v2, as Lectern uses it: create a merchant account,
// send the owner through a hosted onboarding link, and announce the
// `card_payments` capability turning active with a v2 thin event. The
// webhook handler then retrieves the account with
// `include: ["configuration.merchant"]`, which reads it back from here.
import {
  seedMemberships,
  seedOrgs,
  seedStripeAccountId,
  seedUsers,
} from "../../../convex/lib/devSeedFixtures.ts";
import {
  header,
  html,
  json,
  list,
  obj,
  randomId,
  redirect,
  str,
  stripeError,
  type EmulatorRequest,
  type Reply,
  type Route,
} from "./http.ts";
import { escapeHtml, page } from "./pages.ts";
import {
  save,
  state,
  withIdempotency,
  type CapabilityStatus,
  type StoredAccount,
  type StoredAccountLink,
  type V2Event,
} from "./store.ts";
import { deliverThinEvent } from "./webhooks.ts";

const ACCOUNT_LINK_TTL_MS = 10 * 60 * 1000;
const CAPABILITY_UPDATED = "v2.core.account[configuration.merchant].capability_status_updated";

const noSuchAccount = (id: string) =>
  stripeError("v2", 404, { code: "resource_missing", message: `No such account: '${id}'` });

/**
 * The v2 wire shape. Includable properties (configuration, defaults,
 * identity) are null unless the request names them in `include`, as in
 * Stripe's v2 API.
 */
function toWire(account: StoredAccount, include: readonly string[]) {
  const { cardPayments } = account;
  const merchant = {
    applied: true,
    capabilities: {
      card_payments: {
        requested: cardPayments.requested,
        status: cardPayments.status,
        status_details:
          cardPayments.status === "active"
            ? []
            : [{ code: "requirements_past_due", resolution: "provide_info" }],
      },
    },
  };
  return {
    id: account.id,
    object: "v2.core.account",
    applied_configurations: ["merchant"],
    closed: false,
    configuration: include.includes("configuration.merchant")
      ? { customer: null, merchant, recipient: null }
      : null,
    contact_email: account.contact_email,
    created: account.created,
    dashboard: account.dashboard,
    defaults: include.includes("defaults") ? account.defaults : null,
    display_name: account.display_name,
    identity: include.includes("identity") ? account.identity : null,
    livemode: false,
    metadata: account.metadata,
    // Not emulated: Lectern never reads requirements.
    requirements: null,
  };
}

function includeParam(value: Parameters<typeof list>[0]): string[] {
  return list(value).filter((v): v is string => typeof v === "string");
}

function newAccount(fields: Omit<StoredAccount, "created">): StoredAccount {
  return { ...fields, created: new Date().toISOString() };
}

function createAccount(req: EmulatorRequest): Reply {
  const { body } = req;
  const merchant = obj(obj(body.configuration).merchant);
  const requested = obj(obj(obj(merchant.capabilities).card_payments)).requested === true;
  const account = newAccount({
    id: randomId("acct", 16),
    contact_email: str(body, "contact_email") ?? null,
    display_name: str(body, "display_name") ?? null,
    dashboard: str(body, "dashboard") ?? null,
    identity: { country: (str(body, "identity", "country") ?? "US").toLowerCase() },
    defaults: body.defaults ?? null,
    metadata: {},
    cardPayments: { requested, status: requested ? "restricted" : "unsupported" },
  });
  state.accounts[account.id] = account;
  save();
  console.log(`account ${account.id} created (${account.contact_email ?? "no email"})`);
  return json(toWire(account, includeParam(body.include)));
}

function createAccountLink(req: EmulatorRequest): Reply {
  const { body } = req;
  const accountId = str(body, "account");
  if (!accountId || !state.accounts[accountId]) return noSuchAccount(accountId ?? "");
  const useCase = obj(body.use_case);
  if (str(useCase, "type") !== "account_onboarding") {
    return stripeError("v2", 400, {
      message: "Stripe emulator: only use_case.type=account_onboarding is implemented.",
    });
  }
  const onboarding = obj(useCase.account_onboarding);
  const refreshUrl = str(onboarding, "refresh_url");
  const returnUrl = str(onboarding, "return_url");
  if (!refreshUrl || !returnUrl) {
    return stripeError("v2", 400, {
      message: "use_case.account_onboarding needs refresh_url and return_url.",
    });
  }

  const token = randomId("link", 24);
  const expiresAt = Date.now() + ACCOUNT_LINK_TTL_MS;
  state.accountLinks[token] = { account: accountId, refreshUrl, returnUrl, expiresAt, used: false };
  save();
  return json({
    object: "v2.core.account_link",
    account: accountId,
    created: new Date().toISOString(),
    expires_at: new Date(expiresAt).toISOString(),
    livemode: false,
    url: `${req.origin}/connect/onboarding/${token}`,
    use_case: useCase,
  });
}

async function setCardPaymentsStatus(account: StoredAccount, status: CapabilityStatus) {
  if (account.cardPayments.status === status) return;
  account.cardPayments.status = status;
  const event: V2Event = {
    id: randomId("evt", 24),
    object: "v2.core.event",
    type: CAPABILITY_UPDATED,
    created: new Date().toISOString(),
    livemode: false,
    related_object: {
      id: account.id,
      type: "v2.core.account",
      url: `/v2/core/accounts/${account.id}`,
    },
    data: { updated_capability: "card_payments" },
  };
  state.events[event.id] = event;
  save();
  console.log(`account ${account.id} card_payments → ${status}`);
  await deliverThinEvent(event);
}

/** The hosted onboarding link: single use, and sends a stale visitor to `refresh_url`. */
function onboardingAction(
  act: (link: StoredAccountLink, account: StoredAccount) => Promise<Reply> | Reply,
): Route["handler"] {
  return (_req, [token]) => {
    const link = state.accountLinks[token];
    if (!link) return html(page("Not found", "<h1>No such onboarding link</h1>"), 404);
    if (link.used || link.expiresAt < Date.now()) return redirect(link.refreshUrl);
    return act(link, state.accounts[link.account]);
  };
}

function onboardingPage({ returnUrl }: StoredAccountLink, account: StoredAccount): Reply {
  const status = account.cardPayments.status;
  return html(
    page(
      "Connect onboarding",
      `<h1>Set up payments</h1>
      <p class="muted">${escapeHtml(account.contact_email ?? "No contact email")} · ${escapeHtml(account.id)}</p>
      <div style="margin-top:16px">
        <div class="row"><span>Country</span><span>${escapeHtml(account.identity?.country.toUpperCase() ?? "-")}</span></div>
        <div class="row total"><span>Card payments</span><span>${escapeHtml(status)}</span></div>
      </div>
      <div class="actions">
        <form method="post"><button class="primary">Complete onboarding</button></form>
        <a class="button" href="${escapeHtml(returnUrl)}">Return without finishing</a>
      </div>`,
    ),
  );
}

/**
 * Pre-creates a connected, payments-enabled account for every fixture org
 * with `stripeConnected`, under the pinned id `pnpm db:seed` links it to.
 */
export function seedAccounts() {
  for (const [key, org] of Object.entries(seedOrgs)) {
    if (!org.stripeConnected) continue;
    const id = seedStripeAccountId(key as keyof typeof seedOrgs);
    if (state.accounts[id]) continue;
    const owner = seedMemberships.find((m) => m.org === key && m.role === "owner");
    state.accounts[id] = newAccount({
      id,
      contact_email: owner ? seedUsers[owner.user].email : null,
      display_name: org.name,
      dashboard: "full",
      identity: { country: "nz" },
      defaults: { currency: "nzd" },
      metadata: {},
      cardPayments: { requested: true, status: "active" },
    });
  }
  save();
}

export const accountRoutes: Route[] = [
  {
    method: "POST",
    pattern: /^\/v2\/core\/accounts$/,
    handler: (req) =>
      withIdempotency(header(req, "Idempotency-Key"), "platform", () => createAccount(req)),
  },
  {
    method: "GET",
    pattern: /^\/v2\/core\/accounts\/([^/]+)$/,
    handler: (req, [id]) => {
      const account = state.accounts[id];
      return account ? json(toWire(account, includeParam(req.query.include))) : noSuchAccount(id);
    },
  },
  {
    method: "POST",
    pattern: /^\/v2\/core\/account_links$/,
    handler: (req) =>
      withIdempotency(header(req, "Idempotency-Key"), "platform", () => createAccountLink(req)),
  },
  {
    method: "GET",
    pattern: /^\/v2\/core\/events\/([^/]+)$/,
    handler: (_req, [id]) =>
      state.events[id]
        ? json(state.events[id])
        : stripeError("v2", 404, { code: "resource_missing", message: `No such event: '${id}'` }),
  },
  {
    method: "GET",
    pattern: /^\/connect\/onboarding\/([^/]+)$/,
    handler: onboardingAction(onboardingPage),
  },
  {
    method: "POST",
    pattern: /^\/connect\/onboarding\/([^/]+)$/,
    handler: onboardingAction(async (link, account) => {
      link.used = true;
      save();
      await setCardPaymentsStatus(account, "active");
      return redirect(link.returnUrl);
    }),
  },
];
