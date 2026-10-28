/// <reference types="node" />
/**
 * A local stand-in for the parts of Stripe Lectern uses: Checkout Sessions on
 * connected accounts (v1), Accounts v2 with hosted onboarding links, and the
 * webhooks both produce. `pnpm dev` runs it against a local Convex backend,
 * where `getStripe()` points the real `stripe` SDK here, so session creation,
 * webhook signature verification, `checkouts.complete`/`release`, and Connect
 * status tracking all run unchanged.
 *
 * It is stateful rather than a mock: paying, cancelling, or expiring a
 * checkout and completing onboarding change emulator state, and each change
 * is delivered to the Convex HTTP actions as a correctly signed webhook.
 *
 * Fidelity caveat: the payload shapes here are our reading of Stripe's API, so
 * this catches regressions in our own payments code, not a misreading of
 * theirs. Update it from real Stripe payloads whenever we learn something new.
 *
 * Unimplemented routes answer with a Stripe-shaped 404 and a log line naming
 * the route, so a new Stripe call in Lectern shows up here first.
 */
import { createServer, type ServerResponse } from "node:http";
import { accountRoutes, seedAccounts } from "./accounts.ts";
import { checkoutRoutes, expireDueSessions } from "./checkout.ts";
import { STRIPE_EMULATOR_PORT_ENV, STRIPE_EMULATOR_SECRET_KEY } from "./config.ts";
import {
  header,
  html,
  parseRequest,
  randomId,
  stripeError,
  type ApiMode,
  type EmulatorRequest,
  type Reply,
  type Route,
} from "./http.ts";
import { LOOPBACK_HOST, httpUrl } from "../../lib/urls.ts";
import { page } from "./pages.ts";
import { resetRoute } from "./reset.ts";
import { clearState, state } from "./store.ts";

const EXPIRY_SWEEP_MS = 15_000;
const HOST = LOOPBACK_HOST;

// The launcher's readiness probe, and somewhere to land when poking around.
const indexRoute: Route = {
  method: "GET",
  pattern: /^\/$/,
  handler: () =>
    html(
      page(
        "Stripe emulator",
        `<h1>Stripe emulator</h1>
        <p class="muted">${Object.keys(state.accounts).length} connected accounts,
        ${Object.keys(state.checkoutSessions).length} checkout sessions.</p>`,
      ),
    ),
};

const routes: Route[] = [
  indexRoute,
  resetRoute(() => {
    clearState();
    seedAccounts();
  }),
  ...checkoutRoutes,
  ...accountRoutes,
];

function apiMode(path: string): ApiMode | undefined {
  if (path.startsWith("/v1/")) return "v1";
  if (path.startsWith("/v2/")) return "v2";
  return undefined;
}

async function handle(req: EmulatorRequest): Promise<Reply> {
  const mode = apiMode(req.path);
  if (mode && header(req, "Authorization") !== `Bearer ${STRIPE_EMULATOR_SECRET_KEY}`) {
    return stripeError(mode, 401, {
      message: "Invalid API Key provided. The Stripe emulator only accepts its dev key.",
    });
  }
  for (const route of routes) {
    const match = route.method === req.method ? route.pattern.exec(req.path) : null;
    if (match) return route.handler(req, match.slice(1));
  }
  console.warn(`unimplemented route: ${req.method} ${req.path}`);
  return stripeError(mode ?? "v1", 404, {
    message: `Unrecognized request URL (${req.method}: ${req.path}). The Stripe emulator does not implement this route; add it under scripts/emulators/stripe/.`,
  });
}

function send(res: ServerResponse, reply: Reply) {
  switch (reply.kind) {
    case "json":
      res.writeHead(reply.status, {
        "Content-Type": "application/json",
        "Request-Id": randomId("req", 14),
        ...reply.headers,
      });
      res.end(JSON.stringify(reply.body));
      return;
    case "html":
      res.writeHead(reply.status, { "Content-Type": "text/html; charset=utf-8" });
      res.end(reply.body);
      return;
    case "redirect":
      res.writeHead(303, { Location: reply.location });
      res.end();
      return;
  }
}

const port = Number(process.env[STRIPE_EMULATOR_PORT_ENV]);
if (!Number.isInteger(port) || port <= 0) {
  console.error(`Set ${STRIPE_EMULATOR_PORT_ENV} to the port to listen on.`);
  process.exit(1);
}
const origin = httpUrl(HOST, port);

seedAccounts();

const server = createServer((req, res) => {
  void (async () => {
    try {
      const request = await parseRequest(req, origin);
      const reply = await handle(request);
      if (apiMode(request.path)) {
        console.log(
          `${request.method} ${request.path} ${reply.kind === "json" ? reply.status : ""}`,
        );
      }
      send(res, reply);
    } catch (err) {
      console.error(err);
      send(res, stripeError("v1", 500, { type: "api_error", message: (err as Error).message }));
    }
  })();
});

server.listen(port, HOST, () => console.log(`Stripe emulator listening on ${origin}`));
setInterval(() => void expireDueSessions(), EXPIRY_SWEEP_MS).unref();
