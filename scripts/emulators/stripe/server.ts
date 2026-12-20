/// <reference types="node" />
import { createServer } from "node:http";
import type { ServerResponse } from "node:http";
import { Result } from "effect";
import { checkoutRoutes, expireDueSessions } from "./checkout.ts";
import { STRIPE_EMULATOR_PORT_ENV, STRIPE_EMULATOR_SECRET_KEY } from "./config.ts";
import { disputeRoutes } from "./disputes.ts";
import { refundRoutes } from "./refunds.ts";
import {
  badRequestReply,
  html,
  parseRequest,
  parseRequestUrl,
  randomId,
  stripeError,
} from "./http.ts";
import type { ApiMode, EmulatorRequest, Reply, Route } from "./http.ts";
import { LOOPBACK_HOST, httpUrl } from "../../lib/urls.ts";
import { page } from "./pages.ts";
import { resetRoute } from "./reset.ts";
import { clearState, state } from "./store.ts";
import { casesHandled } from "../../../shared/defects.ts";

const EXPIRY_SWEEP_MS = 15_000;
const HOST = LOOPBACK_HOST;

const indexRoute: Route = {
  method: "GET",
  pattern: /^\/$/,
  handler: () =>
    html(
      page(
        "Stripe emulator",
        `<h1>Stripe emulator</h1>
        <p class="muted">${Object.keys(state.checkoutSessions).length} checkout sessions.</p>`,
      ),
    ),
};

const routes: Route[] = [
  indexRoute,
  resetRoute(() => {
    clearState();
  }),
  ...checkoutRoutes,
  ...refundRoutes,
  ...disputeRoutes,
];

function apiMode(path: string): ApiMode | undefined {
  if (path.startsWith("/v1/")) return "v1";

  if (path.startsWith("/v2/")) return "v2";

  return undefined;
}

function unauthorizedReply(path: string, authorization: string | undefined): Reply | undefined {
  const mode = apiMode(path);

  if (!mode || authorization === `Bearer ${STRIPE_EMULATOR_SECRET_KEY}`) return undefined;

  return stripeError(mode, 401, {
    message:
      "Invalid API Key provided. The Stripe emulator only accepts its dev key. Configure your Stripe client with STRIPE_EMULATOR_SECRET_KEY from scripts/emulators/stripe/config.ts.",
  });
}

async function handle(req: EmulatorRequest): Promise<Reply> {
  const mode = apiMode(req.path);

  for (const route of routes) {
    const match = route.method === req.method ? route.pattern.exec(req.path) : null;

    if (match) return await route.handler(req, match.slice(1));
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
    default:
      return casesHandled(reply);
  }
}

const port = Number(process.env[STRIPE_EMULATOR_PORT_ENV]);

if (!Number.isInteger(port) || port <= 0) {
  console.error(`Set ${STRIPE_EMULATOR_PORT_ENV} to the port to listen on.`);
  process.exit(1);
}

const origin = httpUrl(HOST, port);

const server = createServer((req, res) => {
  void (async () => {
    try {
      const url = parseRequestUrl(req, origin);

      if (Result.isFailure(url)) {
        send(res, badRequestReply(url.failure));

        return;
      }

      const unauthorized = unauthorizedReply(url.success.pathname, req.headers.authorization);

      if (unauthorized) {
        console.log(`${req.method} ${url.success.pathname} 401`);
        send(res, unauthorized);

        return;
      }

      const parsed = await parseRequest(req, url.success, origin);

      if (Result.isFailure(parsed)) {
        send(res, badRequestReply(parsed.failure));

        return;
      }

      const request = parsed.success;
      const reply = await handle(request);

      if (apiMode(request.path)) {
        console.log(
          `${request.method} ${request.path} ${reply.kind === "json" ? reply.status : ""}`,
        );
      }

      send(res, reply);
    } catch (cause) {
      console.error(cause);
      send(
        res,
        stripeError("v1", 500, {
          type: "api_error",
          message: cause instanceof Error ? cause.message : String(cause),
        }),
      );
    }
  })();
});

server.listen(port, HOST, () => console.log(`Stripe emulator listening on ${origin}`));

setInterval(() => void expireDueSessions(), EXPIRY_SWEEP_MS).unref();
