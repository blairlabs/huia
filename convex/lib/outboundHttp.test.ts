import { expect, it } from "@effect/vitest";
import { Cause, Effect, Exit } from "effect";
import { HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";
import {
  ResponseBodyTooLargeError,
  outboundHttpFailure,
  readCappedText,
} from "@/convex/lib/outboundHttp";

const request = HttpClientRequest.get("https://discord.test/api/webhooks/1/secret-token");

function responseOf(chunks: Uint8Array[]) {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });

  return HttpClientResponse.fromWeb(request, new Response(body));
}

it.effect("a capped read decodes UTF-8 split across chunks", () =>
  Effect.gen(function* () {
    const bytes = new TextEncoder().encode("Ōtautahi");
    const response = responseOf([bytes.slice(0, 1), bytes.slice(1)]);

    expect(yield* readCappedText(response, bytes.byteLength)).toBe("Ōtautahi");
  }),
);

it.effect("a response without a body reads as empty text", () =>
  Effect.gen(function* () {
    const response = HttpClientResponse.fromWeb(request, new Response(null, { status: 200 }));

    expect(yield* readCappedText(response, 10)).toBe("");
  }),
);

it.effect("a body over the cap fails as too large", () =>
  Effect.gen(function* () {
    const response = responseOf([new Uint8Array(4), new Uint8Array(4)]);

    const exit = yield* Effect.exit(readCappedText(response, 6));

    expect(exit).toEqual(
      Exit.fail(
        new ResponseBodyTooLargeError({
          operation: "readCappedBytes",
          reason: "TooLarge",
          maxBytes: 6,
          message: "Response body is over 6 bytes.",
        }),
      ),
    );
  }),
);

function classify(reason: HttpClientError.HttpClientErrorReason) {
  return outboundHttpFailure(new HttpClientError.HttpClientError({ reason }));
}

it.effect("a transport timeout is Timeout and other transport failures are Network", () =>
  Effect.gen(function* () {
    const timeout = new Cause.TimeoutError("timed out");
    const refused = new TypeError("fetch failed");

    expect(
      yield* classify(new HttpClientError.TransportError({ request, cause: timeout })),
    ).toEqual({
      reason: "Timeout",
      cause: timeout,
    });
    expect(
      yield* classify(new HttpClientError.TransportError({ request, cause: refused })),
    ).toEqual({
      reason: "Network",
      cause: refused,
    });
    expect(yield* outboundHttpFailure(timeout)).toEqual({
      reason: "Timeout",
      cause: timeout,
    });
  }),
);

it.effect("a rejected status keeps only its status, and body failures are ReadBody", () =>
  Effect.gen(function* () {
    const response = HttpClientResponse.fromWeb(request, new Response(null, { status: 429 }));
    const cause = new TypeError("stream reset");

    expect(yield* classify(new HttpClientError.StatusCodeError({ request, response }))).toEqual({
      reason: "HttpStatus",
      status: 429,
    });
    expect(yield* classify(new HttpClientError.DecodeError({ request, response, cause }))).toEqual({
      reason: "ReadBody",
      cause,
    });
  }),
);

it.effect("a request that could not be built is a defect that leaves out the URL", () =>
  Effect.gen(function* () {
    const exit = yield* Effect.exit(
      outboundHttpFailure(
        new HttpClientError.HttpClientError({
          reason: new HttpClientError.InvalidUrlError({ request }),
        }),
      ),
    );

    expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
    expect(String(Cause.squash(Exit.isFailure(exit) ? exit.cause : Cause.empty))).not.toContain(
      "secret-token",
    );
  }),
);
