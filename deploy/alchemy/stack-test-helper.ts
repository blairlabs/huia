import { tmpdir } from "node:os";
import path from "node:path";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Convex from "@alchemy.run/convex";
import { inMemoryState, Resource, Secrets, Stack } from "alchemy";
import { Unowned } from "alchemy/AdoptPolicy";
import * as Alchemist from "alchemy/Alchemist";
import * as Provider from "alchemy/Provider";
import type { ResourceLike } from "alchemy/Resource";
import { ConfigProvider, Effect, Layer, Redacted, Result } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { z } from "zod";
import { parseJson } from "../../shared/json.ts";
import type { JsonValue } from "../../shared/json.ts";
import { authSecretsProviderLayer } from "./auth-secrets.ts";
import { huiaStack } from "./huia-stack.ts";
import { signingKeysProviderLayer } from "./signing-keys.ts";

/** Alchemy's own services, with its run directory outside the repository. */
export const alchemyTestLayer = Alchemist.layer().pipe(
  Layer.provide(
    ConfigProvider.layer(
      ConfigProvider.fromEnv({ env: { ALCHEMY_DIR: path.join(tmpdir(), "huia-alchemy-test") } }),
    ),
  ),
);

/** The URL of the stand-in Convex deployment. */
const DEPLOYMENT_URL = "https://test-otter-1.convex.cloud";

/** The signing keys the stand-in backend makes. */
export const SIGNING_KEYS = [{ id: "test-key", publicKey: "{}" }];

const DEPLOYMENT = {
  deploymentName: "test-otter-1",
  url: DEPLOYMENT_URL,
  siteUrl: "https://test-otter-1.convex.site",
};

type StandIn = ResourceLike<string, object, Record<string, JsonValue>>;

const variableChangesSchema = z.object({
  changes: z.array(z.object({ name: z.string(), value: z.string().nullable() })),
});

const newKeySchema = z.object({
  name: z.string(),
  allowedActions: z.array(z.string()),
  expiresAt: z.number(),
});

const envSchema = z.record(z.string(), z.union([z.string(), z.custom(Redacted.isRedacted)]));

/** Reads the settings a resource was given, with their secrets readable. */
function readEnv(props: StandIn["Props"] | undefined): Record<string, string> {
  const { env } = z.object({ env: envSchema }).parse(props);

  return Object.fromEntries(
    Object.entries(env).map(([name, value]) => [
      name,
      String(Redacted.isRedacted(value) ? Redacted.value(value) : value),
    ]),
  );
}

/** What a test can see and change in the stand-in accounts. */
type Accounts = {
  /** Everything created, pushed, called or deleted, in order. */
  readonly events: string[];
  /** The Convex deployment's environment variables. */
  readonly variables: Record<string, string>;
  /** Every short-lived deploy key made. */
  readonly keys: z.infer<typeof newKeySchema>[];
  /** Replies that take the place of Convex's usual ones, by path. */
  readonly replies: Record<string, () => Response>;
  workersDevName: string | undefined;
  /** Whether the deployment is there already, which a new state store does not know. */
  deploymentExists: boolean;
  /** Changes when a backend file does. */
  backendVersion: number;
  /** Changes when a web file does. */
  webVersion: number;
  /** The props last given to the Worker. */
  worker: object | undefined;
  /** The settings last given to the Worker, with their secrets readable. */
  workerEnv: Record<string, string>;
};

/**
 * Stand-ins for a Cloudflare account and a Convex team. The stack's program, its own two resources
 * and Alchemy's engine are the real ones. Nothing reaches the network, a cloud account or `~/.alchemy`.
 */
export function makeStandInAccounts() {
  const accounts: Accounts = {
    events: [],
    variables: {},
    keys: [],
    replies: {},
    workersDevName: "test-account",
    deploymentExists: false,
    backendVersion: 1,
    webVersion: 1,
    worker: undefined,
    workerEnv: {},
  };

  let pushedVersion = 0;
  let uploadedVersion = 0;

  const answer = (pathname: string, body: JsonValue | undefined): JsonValue => {
    switch (pathname) {
      case "/v1/deployments/test-otter-1/create_deploy_key":
        accounts.keys.push(newKeySchema.parse(body));

        return { deployKey: "prod:test-otter-1|short-lived" };
      case "/api/v1/list_environment_variables":
        return { environmentVariables: { ...accounts.variables } };
      case "/api/action":
        return { status: "success", value: SIGNING_KEYS };
      case "/api/v1/update_environment_variables":
        for (const { name, value } of variableChangesSchema.parse(body).changes) {
          if (value !== null) accounts.variables[name] = value;
        }

        return null;
      default:
        return null;
    }
  };

  const httpClient = HttpClient.make((request) =>
    Effect.gen(function* () {
      const web = yield* HttpClientRequest.toWeb(request).pipe(Effect.orDie);
      const { pathname } = new URL(web.url);
      const text = yield* Effect.promise(async () => await web.text());

      if (web.method === "POST") accounts.events.push(path.basename(pathname));

      const reply = accounts.replies[pathname];

      return HttpClientResponse.fromWeb(
        request,
        reply?.() ?? Response.json(answer(pathname, Result.getOrUndefined(parseJson(text)))),
      );
    }),
  );

  const standIn = (
    type: string,
    attributes: StandIn["Attributes"],
    lifecycle: Partial<Provider.ProviderServiceInput<StandIn>> = {},
  ) =>
    Provider.succeed(Resource<StandIn>(type), {
      reconcile: ({ id, output }) =>
        Effect.sync(() => {
          accounts.events.push(`${output === undefined ? "create" : "update"} ${id}`);

          return attributes;
        }),
      delete: ({ id }) =>
        Effect.sync(() => {
          accounts.events.push(`delete ${id}`);
        }),
      ...lifecycle,
    });

  const providers = Layer.mergeAll(authSecretsProviderLayer, signingKeysProviderLayer).pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        standIn(Convex.Project.Type, { projectId: 1 }),
        standIn(Convex.Deployment.Type, DEPLOYMENT, {
          stables: ["deploymentName", "url", "siteUrl"],
          read: () =>
            Effect.sync(() => (accounts.deploymentExists ? Unowned(DEPLOYMENT) : undefined)),
        }),
        standIn(
          Convex.Functions.Type,
          { url: DEPLOYMENT_URL },
          {
            diff: () =>
              Effect.sync(() => ({
                action: accounts.backendVersion === pushedVersion ? "noop" : "update",
              })),
            reconcile: ({ news }) =>
              Effect.sync(() => {
                accounts.events.push("push Functions");
                pushedVersion = accounts.backendVersion;

                Object.assign(accounts.variables, readEnv(news));

                return { url: DEPLOYMENT_URL };
              }),
          },
        ),
        standIn(
          "Cloudflare.Worker",
          {},
          {
            diff: () =>
              Effect.sync(() =>
                accounts.webVersion === uploadedVersion ? undefined : { action: "update" as const },
              ),
            reconcile: ({ id, news, output }) =>
              Effect.sync(() => {
                accounts.events.push(`${output === undefined ? "create" : "update"} ${id}`);
                accounts.worker = news;
                uploadedVersion = accounts.webVersion;
                accounts.workerEnv = readEnv(news);

                return {};
              }),
          },
        ),
        standIn(
          Cloudflare.Workers.Subdomain.Type,
          {},
          {
            list: () =>
              Effect.sync(() =>
                accounts.workersDevName === undefined
                  ? []
                  : [{ subdomain: accounts.workersDevName }],
              ),
          },
        ),
        Layer.succeed(
          Convex.Credentials,
          Effect.succeed({
            token: Redacted.make("team-token"),
            apiBaseUrl: "https://api.convex.dev/v1",
          }),
        ),
        Layer.succeed(HttpClient.HttpClient, httpClient),
      ),
    ),
  );

  return { accounts, providers };
}

type StandInAccounts = ReturnType<typeof makeStandInAccounts>;

/** One stage of Huia on stand-in accounts, with its own state store. */
export function makeSite(
  { accounts, providers }: StandInAccounts = makeStandInAccounts(),
  stage = "production",
) {
  const state = inMemoryState();

  const stackWith = (settings: Readonly<Record<string, string>>) =>
    Stack(
      "Huia",
      {
        providers,
        state,
        secrets: [
          // eslint-disable-next-line effecttsgo/any-unknown-in-error-context -- Alchemy types the failure of any `secrets` layer as unknown.
          ConfigProvider.layer(ConfigProvider.fromEnv({ env: { ...settings } })),
          Secrets.ProcessEnv({ disabled: true }),
        ],
      },
      huiaStack.pipe(Effect.catchTag("SiteSettingsError", Effect.die)),
    );

  const plan = (settings: Readonly<Record<string, string>> = {}, adopt = false) =>
    Alchemist.plan({ stack: stackWith(settings), operation: "deploy", stage, adopt });

  return {
    accounts,
    /** Plans a deploy with only `settings`. */
    plan,
    /** Plans and applies a deploy with only `settings`. */
    deploy: (settings?: Readonly<Record<string, string>>, options?: { adopt: boolean }) =>
      plan(settings, options?.adopt).pipe(Effect.flatMap(Alchemist.apply)),
    /** Plans and applies removing the stage. */
    destroy: Alchemist.plan({ stack: stackWith({}), operation: "destroy", stage }).pipe(
      Effect.flatMap(Alchemist.apply),
    ),
  };
}
