import { Effect, Result } from "effect";
import { expect, test } from "vite-plus/test";
import { STRIPE_WEBHOOK_PATH } from "../../../shared/stripe-webhook.ts";
import {
  SETTINGS,
  UNREADABLE_SETTINGS,
  failureOf,
  failureScenarios,
  runStep,
} from "./step-test-helper.ts";

const { ConvexCli } = await import("../convex-cli.ts");

const { canKeepWebhook, stripeStep, supersededWebhooks } = await import("./stripe.ts");

const live = { id: "we_live", status: "enabled" };

test("a new key for the same account keeps the webhook whose secret Convex holds", () => {
  expect(canKeepWebhook([live], "we_live", "whsec_live")).toBe(true);
});

test("switching back to live after test mode does not keep the live webhook with the test secret", () => {
  expect(canKeepWebhook([live], "we_test", "whsec_test")).toBe(false);
});

test("a disabled webhook, or one with no saved secret, is replaced", () => {
  expect(canKeepWebhook([{ id: "we_live", status: "disabled" }], "we_live", "whsec_live")).toBe(
    false,
  );
  expect(canKeepWebhook([live], "we_live", "")).toBe(false);
});

test("a rerun after a failed cleanup removes the old webhook and keeps the active one", () => {
  const old = { id: "we_old", status: "enabled" };

  expect(canKeepWebhook([old, live], "we_live", "whsec_live")).toBe(true);
  expect(supersededWebhooks([old, live], "we_live")).toEqual([old]);
});

const files = { ".env": SETTINGS };

const URL_AT_CONVEX = `https://test.convex.site${STRIPE_WEBHOOK_PATH}`;

const readEnv = Effect.gen(function* () {
  const convex = yield* ConvexCli;

  return yield* Effect.all({
    key: convex.readEnv("prod:key", "STRIPE_SECRET_KEY"),
    webhookId: convex.readEnv("prod:key", "STRIPE_WEBHOOK_ID"),
    webhookSecret: convex.readEnv("prod:key", "STRIPE_WEBHOOK_SECRET"),
  });
});

/** A Stripe account whose webhooks are `ids`, all enabled at this deployment's URL, plus one for another site. */
function stripeAccount(ids: readonly string[]) {
  return ({ method }: Request) => {
    if (method === "DELETE") return Response.json({ deleted: true });

    if (method === "POST") {
      return Response.json({
        id: "we_new",
        url: URL_AT_CONVEX,
        status: "enabled",
        secret: "whsec_new",
      });
    }

    return Response.json({
      data: [
        ...ids.map((id) => ({ id, url: URL_AT_CONVEX, status: "enabled" })),
        { id: "we_other", url: "https://other.example.org/hook", status: "enabled" },
      ],
    });
  };
}

test("a first key creates the webhook and saves its secret on Convex", async () => {
  const { outcome } = await runStep(Effect.andThen(stripeStep, readEnv), {
    input: "rk_key\n",
    files,
  });

  expect(Result.getOrThrow(outcome)).toEqual({
    key: "rk_key",
    webhookId: "we_test",
    webhookSecret: "whsec_test",
  });
});

test("a blank key skips Stripe", async () => {
  const { outcome } = await runStep(Effect.andThen(stripeStep, readEnv), { input: "\n", files });

  expect(Result.getOrThrow(outcome)).toEqual({ key: "", webhookId: "", webhookSecret: "" });
});

test("a new key keeps the saved webhook and deletes only its leftovers", async () => {
  const saved = { STRIPE_WEBHOOK_ID: "we_live", STRIPE_WEBHOOK_SECRET: "whsec_live" };

  const { outcome, sent, stdout } = await runStep(
    ConvexCli.use((convex) => convex.setEnv("prod:key", saved)).pipe(
      Effect.andThen(stripeStep),
      Effect.andThen(readEnv),
    ),
    { input: "rk_new\n", files, http: stripeAccount(["we_old", "we_live"]) },
  );

  expect(Result.getOrThrow(outcome)).toEqual({
    key: "rk_new",
    webhookId: "we_live",
    webhookSecret: "whsec_live",
  });
  expect(sent).toEqual([
    "GET https://api.stripe.com/v1/webhook_endpoints?limit=100",
    "DELETE https://api.stripe.com/v1/webhook_endpoints/we_old",
  ]);
  expect(stdout).toContain("Kept the webhook at");
});

test("a webhook whose secret Convex does not have is replaced, then deleted", async () => {
  const { outcome, sent } = await runStep(Effect.andThen(stripeStep, readEnv), {
    input: "rk_key\n",
    files,
    http: stripeAccount(["we_old"]),
  });

  expect(Result.getOrThrow(outcome)).toMatchObject({ webhookId: "we_new" });
  expect(sent.slice(1)).toEqual([
    "POST https://api.stripe.com/v1/webhook_endpoints",
    "DELETE https://api.stripe.com/v1/webhook_endpoints/we_old",
  ]);
});

test.each(
  failureScenarios(stripeStep, {
    CommandFailedError: { input: "rk_key\n", files, commands: () => ({ code: 1 }) },
    CommandSpawnError: { input: "rk_key\n", files, commands: "missing" },
    DotenvValueError: { input: `rk_'"\n`, files, commands: () => ({}) },
    FileAccessError: { input: "rk_key\n", files: UNREADABLE_SETTINGS },
    HttpRequestError: { input: "rk_key\n", files, http: () => new Response("<html>ok</html>") },
    QuitError: {},
    ServiceApiError: {
      input: "rk_key\n",
      files,
      http: () => Response.json({ error: { message: "Invalid API Key" } }, { status: 401 }),
    },
    SettingMissingError: { input: "rk_key\n" },
  }),
)("%s ends the step", async (tag, scenario) => {
  expect(await failureOf(stripeStep, scenario)).toBe(tag);
});
