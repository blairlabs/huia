import type { HostedRequest } from "@/lib/hosted-request";
import { answerHealthCheck, HEALTH_PATH, SECURITY_HEADERS } from "@/lib/web-server";

/** The part of a Worker's `ExecutionContext` that Huia uses. */
type WorkerContext = { waitUntil: (work: Promise<unknown>) => void };

/** A Worker's settings, which Huia reads from `process.env` instead. */
type WorkerEnv = Readonly<Record<string, string>>;

/** Copies `response`, because the headers of one that `fetch` returned cannot be changed. */
function withSecurityHeaders(response: Response): Response {
  const secured = new Response(response.body, response);

  for (const [name, value] of Object.entries(SECURITY_HEADERS)) secured.headers.set(name, value);

  return secured;
}

/**
 * Builds the Cloudflare Worker that answers requests with `serve`. It does what Nitro does on Bun:
 * answers `/health`, adds the security headers, and gives each request its visitor's address and `waitUntil`.
 *
 * Cloudflare sets `cf-connecting-ip` itself and replaces one a visitor sends, so it stands in for the
 * socket address that a Worker cannot see.
 */
export function createWorkerHandler(serve: (request: Request) => Response | Promise<Response>) {
  return {
    /** Answers one request, as the Workers runtime calls it. */
    async fetch(request: Request, _env: WorkerEnv, context: WorkerContext): Promise<Response> {
      if (new URL(request.url).pathname === HEALTH_PATH) {
        return withSecurityHeaders(answerHealthCheck());
      }

      const hosted: HostedRequest = Object.assign(request, {
        ip: request.headers.get("cf-connecting-ip") ?? undefined,
        waitUntil: (work: Promise<unknown>) => {
          context.waitUntil(work);
        },
      });

      return withSecurityHeaders(await serve(hosted));
    },
  };
}
