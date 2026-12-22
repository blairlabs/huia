import { Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { outboundHttpClientLayer } from "../../convex/lib/outboundHttp.ts";

/**
 * Builds the CLI's outbound `HttpClient` Layer on a `fetch` that never reaches the network: it records each request and resolves with what `answer` returns, or rejects with what it throws.
 *
 * @returns The Layer, and the requests sent so far.
 */
export function answerRequests(answer: (request: Request) => Response) {
  const sent: Request[] = [];

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);

    sent.push(request);

    return await Promise.resolve(answer(request));
  };

  return {
    sent,
    layer: outboundHttpClientLayer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetch))),
  };
}

/** The error Bun's `fetch` rejects with when a host refuses the connection; it has a `code` and, unlike Node's, no `cause`. */
export function bunConnectionRefused(): TypeError {
  return Object.assign(new TypeError("ECONNREFUSED: Unable to connect."), {
    code: "ECONNREFUSED",
  });
}
