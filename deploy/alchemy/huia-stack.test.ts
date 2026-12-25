import { expect, layer } from "@effect/vitest";
import * as Alchemist from "alchemy/Alchemist";
import { Cause, Effect, Exit } from "effect";
import type { Scope } from "effect";
import { describe } from "vite-plus/test";
import {
  alchemyTestLayer,
  makeSite,
  makeStandInAccounts,
  SIGNING_KEYS,
} from "./stack-test-helper.ts";

const GENERATED = /^[\da-f]{64}$/;

const SUPPLIED = {
  BETTER_AUTH_SECRET: "supplied-auth-secret-0123456789abcdef",
  AUTH_PROXY_SECRET: "supplied-proxy-secret-0123456789abcdef",
};

/** Runs `program` under Alchemy's services and returns why it failed, as Alchemy would log it. */
const failureOf = <A, E>(program: Effect.Effect<A, E, Alchemist.Services | Scope.Scope>) =>
  Effect.map(Effect.exit(program), (exit) =>
    Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "It did not fail.",
  );

/** Deploys a new site that should be refused. */
const refuseDeploy = Effect.fnUntraced(function* (
  settings: Readonly<Record<string, string>>,
  stage?: string,
) {
  const { accounts, deploy } = makeSite(undefined, stage);

  return { failure: yield* failureOf(deploy(settings)), events: accounts.events };
});

layer(alchemyTestLayer)((it) => {
  describe("a deploy", () => {
    it.effect("creates the deployment, functions, signing keys and Worker in that order", () =>
      Effect.gen(function* () {
        const { accounts, deploy } = makeSite();
        const output = yield* deploy();

        expect(output).toEqual({
          url: "https://huia-production.test-account.workers.dev",
          convexDashboard: "https://dashboard.convex.dev/d/test-otter-1",
        });
        expect(accounts.events).toEqual([
          "create Project",
          "create Backend",
          "update_environment_variables",
          "push Functions",
          "create_deploy_key",
          "action",
          "update_environment_variables",
          "delete_deploy_key",
          "create Web",
        ]);
        expect(accounts.variables).toEqual({
          APP_URL: "https://huia-production.test-account.workers.dev",
          BETTER_AUTH_SECRET: expect.stringMatching(GENERATED),
          AUTH_PROXY_SECRET: expect.stringMatching(GENERATED),
          JWKS: JSON.stringify(SIGNING_KEYS),
        });
        expect(accounts.worker).toMatchObject({
          name: "huia-production",
          workersDev: { enabled: true, previewsEnabled: false },
          observability: { logs: { invocationLogs: false } },
          assets: { headers: expect.stringContaining("  X-Frame-Options: DENY\n") },
        });
      }),
    );

    it.effect("serves a site with its own domain there alone", () =>
      Effect.gen(function* () {
        const standIns = makeStandInAccounts();
        const { accounts, deploy } = makeSite(standIns);

        accounts.workersDevName = undefined;

        const output = yield* deploy({ HUIA_DOMAIN: " Events.Example.org " });

        expect(output).toMatchObject({ url: "https://events.example.org" });
        expect(accounts.variables).toMatchObject({ APP_URL: "https://events.example.org" });
        expect(accounts.workerEnv).toMatchObject({ VITE_APP_URL: "https://events.example.org" });
        expect(accounts.worker).toMatchObject({
          domain: "events.example.org",
          workersDev: { enabled: false, previewsEnabled: false },
        });
      }),
    );

    it.effect("detaches the domain and goes back to workers.dev when the setting is removed", () =>
      Effect.gen(function* () {
        const { accounts, deploy } = makeSite();

        yield* deploy({ HUIA_DOMAIN: "events.example.org" });
        accounts.events.length = 0;
        yield* deploy();

        expect(accounts.events).toEqual(["update Web"]);
        expect(accounts.worker).toMatchObject({
          domain: null,
          workersDev: { enabled: true, previewsEnabled: false },
        });
        expect(accounts.workerEnv).toMatchObject({
          VITE_APP_URL: "https://huia-production.test-account.workers.dev",
        });
      }),
    );

    it.effect("leaves error reporting off without a Sentry DSN", () =>
      Effect.gen(function* () {
        const { accounts, deploy } = makeSite();

        yield* deploy();

        expect(accounts.workerEnv).not.toHaveProperty("VITE_SENTRY_DSN");
      }),
    );

    it.effect("leaves tracing off without a traces endpoint", () =>
      Effect.gen(function* () {
        const { accounts, deploy } = makeSite();

        yield* deploy();

        expect(accounts.workerEnv).not.toHaveProperty("HUIA_OTLP_TRACES_URL");
      }),
    );

    it.effect("gives Convex the email, single sign-on and Stripe settings that have a value", () =>
      Effect.gen(function* () {
        const settings = {
          RESEND_API_KEY: "re_test",
          EMAIL_FROM: "Example Club <events@mail.example.org>",
          RESEND_WEBHOOK_SECRET: "whsec_resend",
          OIDC_ISSUER: "https://sso.example.org/application/o/huia/",
          OIDC_CLIENT_ID: "huia",
          OIDC_CLIENT_SECRET: "oidc-secret",
          STRIPE_SECRET_KEY: "rk_test_1",
          STRIPE_WEBHOOK_SECRET: "whsec_stripe",
        };

        const { accounts, deploy } = makeSite();

        yield* deploy({ ...settings, OIDC_NAME: " " });

        expect(accounts.variables).toMatchObject(settings);
        expect(accounts.variables).not.toHaveProperty("OIDC_NAME");
        expect(accounts.workerEnv).not.toHaveProperty("STRIPE_SECRET_KEY");
      }),
    );

    it.effect("gives the Worker the Sentry DSN", () =>
      Effect.gen(function* () {
        const dsn = "https://key@errors.example.org/1";
        const { accounts, deploy } = makeSite();

        yield* deploy({ VITE_SENTRY_DSN: dsn });

        expect(accounts.workerEnv).toMatchObject({ VITE_SENTRY_DSN: dsn });
      }),
    );

    it.effect("gives the Worker the traces endpoint", () =>
      Effect.gen(function* () {
        const url = "https://otel.example.org/v1/traces";
        const { accounts, deploy } = makeSite();

        yield* deploy({ HUIA_OTLP_TRACES_URL: url });

        expect(accounts.workerEnv).toMatchObject({ HUIA_OTLP_TRACES_URL: url });
      }),
    );

    it.effect("changes nothing when it runs again", () =>
      Effect.gen(function* () {
        const { accounts, plan, deploy } = makeSite();

        yield* deploy();
        accounts.events.length = 0;

        expect(Alchemist.hasChanges(yield* plan())).toBe(false);
        yield* deploy();
        expect(accounts.events).toEqual([]);
      }),
    );

    it.effect(
      "pushes changed functions and checks the signing keys before it updates the Worker",
      () =>
        Effect.gen(function* () {
          const { accounts, deploy } = makeSite();

          yield* deploy();
          accounts.events.length = 0;
          accounts.backendVersion += 1;
          yield* deploy();

          expect(accounts.events).toEqual([
            "push Functions",
            "create_deploy_key",
            "delete_deploy_key",
            "update Web",
          ]);
        }),
    );

    for (const [change, version] of [
      ["functions", "backendVersion"],
      ["pages", "webVersion"],
    ] as const) {
      it.effect(`stops before new ${change} when a secret cannot be restored`, () =>
        Effect.gen(function* () {
          const { accounts, deploy } = makeSite();

          yield* deploy();
          accounts.variables.BETTER_AUTH_SECRET = "";
          accounts[version] += 1;
          accounts.events.length = 0;
          accounts.replies["/api/v1/update_environment_variables"] = () =>
            new Response("", { status: 500 });

          expect(yield* failureOf(deploy())).toContain("asked to store the site's auth secrets");
          expect(accounts.events).toEqual(["update_environment_variables"]);
        }),
      );
    }

    it.effect("stores the signing keys again when JWKS was cleared", () =>
      Effect.gen(function* () {
        const { accounts, deploy } = makeSite();

        yield* deploy();
        accounts.variables.JWKS = "";
        yield* deploy();

        expect(accounts.variables.JWKS).toBe(JSON.stringify(SIGNING_KEYS));
      }),
    );
  });

  describe("before anything is created, a deploy stops", () => {
    it.effect("when the Cloudflare account has no workers.dev name", () =>
      Effect.gen(function* () {
        const standIns = makeStandInAccounts();
        const { accounts, deploy } = makeSite(standIns);

        accounts.workersDevName = undefined;

        expect(yield* failureOf(deploy())).toContain("has no workers.dev name yet");
        expect(accounts.events).toEqual([]);
      }),
    );

    it.effect("when a setting names another account's workers.dev address", () =>
      Effect.gen(function* () {
        const { failure, events } = yield* refuseDeploy({
          CLOUDFLARE_WORKERS_SUBDOMAIN: "https://test-account.workers.dev",
        });

        expect(failure).toContain("not this Cloudflare account's workers.dev name, test-account");
        expect(events).toEqual([]);
      }),
    );

    it.effect("when the stage cannot be part of an address", () =>
      Effect.gen(function* () {
        const { failure, events } = yield* refuseDeploy({}, "live_james");

        expect(failure).toContain('The stage "live_james" cannot be part');
        expect(events).toEqual([]);
      }),
    );

    it.effect("when the domain is not a hostname", () =>
      Effect.gen(function* () {
        const { failure, events } = yield* refuseDeploy({
          HUIA_DOMAIN: "https://events.example.org/",
        });

        expect(failure).toContain('HUIA_DOMAIN is "https://events.example.org/"');
        expect(events).toEqual([]);

        const hyphenated = yield* refuseDeploy({ HUIA_DOMAIN: "events.xn--q9jyb4c-" });

        expect(hyphenated.failure).toContain('HUIA_DOMAIN is "events.xn--q9jyb4c-"');
        expect(hyphenated.events).toEqual([]);
      }),
    );

    it.effect("but not when the domain's last label is an encoded international one", () =>
      Effect.gen(function* () {
        const output = yield* makeSite().deploy({ HUIA_DOMAIN: "events.xn--q9jyb4c" });

        expect(output).toMatchObject({ url: "https://events.xn--q9jyb4c" });
      }),
    );

    it.effect("when the Sentry DSN is not a URL", () =>
      Effect.gen(function* () {
        const { failure, events } = yield* refuseDeploy({ VITE_SENTRY_DSN: "key@errors" });

        expect(failure).toContain("VITE_SENTRY_DSN is not a URL");
        expect(events).toEqual([]);
      }),
    );

    it.effect("when the traces endpoint is not a URL", () =>
      Effect.gen(function* () {
        const { failure, events } = yield* refuseDeploy({ HUIA_OTLP_TRACES_URL: "otel:4318" });

        expect(failure).toContain("HUIA_OTLP_TRACES_URL is not a URL");
        expect(events).toEqual([]);
      }),
    );

    it.effect("when a supplied secret would stop Huia working", () =>
      Effect.gen(function* () {
        const short = yield* refuseDeploy({ BETTER_AUTH_SECRET: "short" });

        const spaced = yield* refuseDeploy({
          AUTH_PROXY_SECRET: "spaces are not allowed in a header name",
        });

        expect(short.failure).toContain("BETTER_AUTH_SECRET has fewer than 32 characters");
        expect(spaced.failure).toContain(
          "AUTH_PROXY_SECRET has characters an HTTP header name cannot carry",
        );
        expect([...short.events, ...spaced.events]).toEqual([]);
      }),
    );
  });

  describe("auth secrets", () => {
    it.effect("come from the settings, and stay when the settings are removed", () =>
      Effect.gen(function* () {
        const { accounts, plan, deploy } = makeSite();

        yield* deploy(SUPPLIED);
        expect(accounts.variables).toMatchObject(SUPPLIED);

        expect(Alchemist.hasChanges(yield* plan({ BETTER_AUTH_SECRET: "" }))).toBe(false);
      }),
    );

    it.effect("cannot be replaced from the settings", () =>
      Effect.gen(function* () {
        const { plan, deploy } = makeSite();

        yield* deploy();

        expect(yield* failureOf(plan(SUPPLIED))).toContain(
          "Copy the value from the Convex dashboard",
        );
      }),
    );

    it.effect("reach the Worker when the proxy secret is changed on Convex and then supplied", () =>
      Effect.gen(function* () {
        const { AUTH_PROXY_SECRET } = SUPPLIED;
        const { accounts, plan, deploy } = makeSite();

        yield* deploy();
        accounts.variables.AUTH_PROXY_SECRET = AUTH_PROXY_SECRET;
        accounts.events.length = 0;

        expect(yield* failureOf(deploy())).toContain("Copy the value from the Convex dashboard");
        expect(accounts.events).toEqual([]);

        yield* deploy({ AUTH_PROXY_SECRET });
        expect(accounts.events).toEqual(["update Web"]);
        expect(accounts.workerEnv).toMatchObject({ HUIA_AUTH_PROXY_SECRET: AUTH_PROXY_SECRET });
        expect(Alchemist.hasChanges(yield* plan())).toBe(false);
      }),
    );

    it.effect("are saved after BETTER_AUTH_SECRET is changed on Convex and then supplied", () =>
      Effect.gen(function* () {
        const { BETTER_AUTH_SECRET } = SUPPLIED;
        const { accounts, plan, deploy } = makeSite();

        yield* deploy();
        accounts.variables.BETTER_AUTH_SECRET = BETTER_AUTH_SECRET;
        yield* deploy({ BETTER_AUTH_SECRET });

        expect(Alchemist.hasChanges(yield* plan())).toBe(false);
      }),
    );

    it.effect("are put back from the saved copy when they are missing from Convex", () =>
      Effect.gen(function* () {
        const { accounts, deploy } = makeSite();

        yield* deploy(SUPPLIED);
        accounts.variables.BETTER_AUTH_SECRET = "";

        expect(yield* failureOf(deploy({ BETTER_AUTH_SECRET: "x".repeat(32) }))).toContain(
          "is not the one this site was set up with",
        );

        accounts.events.length = 0;
        expect(yield* failureOf(deploy({ AUTH_PROXY_SECRET: "x".repeat(32) }))).toContain(
          "AUTH_PROXY_SECRET is already set for this site",
        );
        expect(accounts.events).toEqual([]);

        yield* deploy();
        expect(accounts.events).toEqual(["update_environment_variables", "update Web"]);
        expect(accounts.variables).toMatchObject(SUPPLIED);
      }),
    );

    it.effect("are not replaced on an old site after its state store is lost", () =>
      Effect.gen(function* () {
        const standIns = makeStandInAccounts();
        const { accounts } = standIns;

        yield* makeSite(standIns).deploy();
        accounts.deploymentExists = true;

        const before = { ...accounts.variables };
        const { BETTER_AUTH_SECRET = "", AUTH_PROXY_SECRET = "" } = before;
        const recovered = makeSite(standIns);

        expect(yield* failureOf(recovered.deploy())).toContain("OwnedBySomeoneElse");
        expect(yield* failureOf(recovered.deploy({}, { adopt: true }))).toContain(
          "Copy the value from the Convex dashboard",
        );
        expect(accounts.variables).toEqual(before);

        yield* recovered.deploy({ BETTER_AUTH_SECRET, AUTH_PROXY_SECRET }, { adopt: true });
        expect(accounts.variables).toEqual(before);
      }),
    );
  });

  describe("removing a stage", () => {
    it.effect("is refused before anything changes", () =>
      Effect.gen(function* () {
        const { accounts, deploy, destroy } = makeSite();

        yield* deploy({ HUIA_DISPOSABLE_STAGE: "test" });
        accounts.events.length = 0;

        const failure = yield* failureOf(destroy);

        for (const name of ["Project", "Backend", "AuthSecrets"]) {
          expect(failure).toContain(`delete '${name}'`);
        }

        expect(accounts.events).toEqual([]);
      }),
    );

    it.effect("works once a deploy has named it as disposable", () =>
      Effect.gen(function* () {
        const { accounts, deploy, destroy } = makeSite(undefined, "test");

        yield* deploy();
        accounts.events.length = 0;
        yield* deploy({ HUIA_DISPOSABLE_STAGE: "test" });
        expect(accounts.events).toEqual(["update Backend"]);

        accounts.events.length = 0;
        yield* destroy;
        expect(accounts.events).toEqual([
          "delete Web",
          "delete Functions",
          "delete Backend",
          "delete Project",
        ]);
      }),
    );
  });

  describe("the short-lived deploy key", () => {
    it.effect("can only check and store the signing keys, for an hour", () =>
      Effect.gen(function* () {
        const { accounts, deploy } = makeSite();
        yield* deploy();

        expect(accounts.keys).toEqual([
          {
            name: "huia-release-0",
            allowedActions: [
              "deployment:env:view",
              "deployment:env:write",
              "deployment:functions:runInternalActions",
            ],
            expiresAt: 60 * 60 * 1000,
          },
        ]);
      }),
    );

    for (const [reply, answer] of [
      ["not JSON", () => new Response('{"value":[{"privateKey":"leaked-key"')],
      ["an unknown shape", () => Response.json({ value: "leaked-key" })],
      ["a refusal", () => new Response("leaked-key", { status: 500 })],
    ] as const) {
      it.effect(`is deleted, and the error quotes nothing, when the reply is ${reply}`, () =>
        Effect.gen(function* () {
          const { accounts, deploy } = makeSite();

          accounts.replies["/api/action"] = answer;

          const failure = yield* failureOf(deploy());

          expect(failure).toContain("asked to read the site's signing keys");
          expect(failure).not.toContain("leaked");
          expect(failure).not.toContain("privateKey");
          expect(accounts.events.at(-1)).toBe("delete_deploy_key");
        }),
      );
    }
  });
});
