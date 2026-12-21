import { Cause, Effect, Exit } from "effect";
import { HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";
import { expect, test } from "vite-plus/test";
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

test("a capped read decodes UTF-8 split across chunks", async () => {
  const bytes = new TextEncoder().encode("Ōtautahi");
  const response = responseOf([bytes.slice(0, 1), bytes.slice(1)]);

  expect(await Effect.runPromise(readCappedText(response, bytes.byteLength))).toBe("Ōtautahi");
});

test("a response without a body reads as empty text", async () => {
  const response = HttpClientResponse.fromWeb(request, new Response(null, { status: 200 }));

  expect(await Effect.runPromise(readCappedText(response, 10))).toBe("");
});

test("a body over the cap fails as too large", async () => {
  const response = responseOf([new Uint8Array(4), new Uint8Array(4)]);

  const exit = await Effect.runPromiseExit(readCappedText(response, 6));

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
});

async function classify(reason: HttpClientError.HttpClientErrorReason) {
  return await Effect.runPromise(
    outboundHttpFailure(new HttpClientError.HttpClientError({ reason })),
  );
}

test("a transport timeout is Timeout and other transport failures are Network", async () => {
  const timeout = new Cause.TimeoutError("timed out");
  const refused = new TypeError("fetch failed");

  expect(await classify(new HttpClientError.TransportError({ request, cause: timeout }))).toEqual({
    reason: "Timeout",
    cause: timeout,
  });
  expect(await classify(new HttpClientError.TransportError({ request, cause: refused }))).toEqual({
    reason: "Network",
    cause: refused,
  });
  expect(await Effect.runPromise(outboundHttpFailure(timeout))).toEqual({
    reason: "Timeout",
    cause: timeout,
  });
});

test("a rejected status keeps only its status, and body failures are ReadBody", async () => {
  const response = HttpClientResponse.fromWeb(request, new Response(null, { status: 429 }));
  const cause = new TypeError("stream reset");

  expect(await classify(new HttpClientError.StatusCodeError({ request, response }))).toEqual({
    reason: "HttpStatus",
    status: 429,
  });
  expect(await classify(new HttpClientError.DecodeError({ request, response, cause }))).toEqual({
    reason: "ReadBody",
    cause,
  });
});

test("a request that could not be built is a defect that leaves out the URL", async () => {
  const exit = await Effect.runPromiseExit(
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
});
