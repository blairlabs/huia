import { Console, Effect } from "effect";
import { FindMyWay, HttpRouter, HttpServer, HttpServerRequest } from "effect/http";
import { checkoutRoutes } from "./checkout.ts";
import { STRIPE_EMULATOR_SECRET_KEY } from "./config.ts";
import { disputeRoutes } from "./disputes.ts";
import {
  CurrentEmulatorRequest,
  badRequestReply,
  html,
  parseRequest,
  parseRequestUrl,
  route,
  stripeError,
  toResponse,
} from "./http.ts";
import type { ApiMode, Reply } from "./http.ts";
import { page } from "./pages.ts";
import { refundRoutes } from "./refunds.ts";
import { resetRoute } from "./reset.ts";
import { clearState, state } from "./store.ts";

const indexRoute = route("GET", "/", () =>
  Effect.sync(() =>
    html(
      page(
        "Stripe emulator",
        `<h1>Stripe emulator</h1>
        <p class="muted">${Object.keys(state.checkoutSessions).length} checkout sessions.</p>`,
      ),
    ),
  ),
);

const routes = HttpRouter.addAll([
  indexRoute,
  resetRoute(clearState),
  ...checkoutRoutes,
  ...refundRoutes,
  ...disputeRoutes,
]);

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

function unimplementedRoute(method: string, path: string) {
  return Effect.as(
    Console.warn(`unimplemented route: ${method} ${path}`),
    toResponse(
      stripeError(apiMode(path) ?? "v1", 404, {
        message: `Unrecognized request URL (${method}: ${path}). The Stripe emulator does not implement this route; add it under scripts/emulators/stripe/.`,
      }),
    ),
  );
}

function serverError(cause: unknown) {
  return Effect.as(
    Console.error(cause),
    toResponse(
      stripeError("v1", 500, {
        type: "api_error",
        message: cause instanceof Error ? cause.message : String(cause),
      }),
    ),
  );
}

/** Answers as Stripe at `origin` on the current `HttpServer` until the scope closes. It checks a request's URL, then its key, then its body, then its route. */
export const serveStripeEmulator = Effect.fn("serveStripeEmulator")(function* (origin: string) {
  const router = yield* HttpRouter.toHttpEffect(routes).pipe(
    Effect.provideService(HttpRouter.RouterConfig, {
      ...FindMyWay.strictConfig,
      maxParamLength: Number.POSITIVE_INFINITY,
    }),
  );

  const app = Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const { method } = request;
    const url = yield* Effect.fromResult(parseRequestUrl(request.url, origin));
    const path = url.pathname;
    const unauthorized = unauthorizedReply(path, request.headers.authorization);

    if (unauthorized) {
      yield* Console.log(`${method} ${path} 401`);

      return toResponse(unauthorized);
    }

    const parsed = yield* parseRequest(request, url, origin);

    const response = yield* router.pipe(
      Effect.provideService(CurrentEmulatorRequest, parsed),
      Effect.provideService(HttpServerRequest.HttpServerRequest, request.modify({ url: path })),
      Effect.catchReason("HttpServerError", "RouteNotFound", () =>
        unimplementedRoute(method, path),
      ),
    );

    if (apiMode(path)) yield* Console.log(`${method} ${path} ${response.status}`);

    return response;
  }).pipe(
    Effect.catchTags({
      BadRequestError: (error) => Effect.succeed(toResponse(badRequestReply(error))),
      HttpServerError: serverError,
    }),
    Effect.catchDefect(serverError),
  );

  yield* HttpServer.serveEffect(app);
});
