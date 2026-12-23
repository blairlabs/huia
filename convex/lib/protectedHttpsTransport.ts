/*
 * The MIT License (MIT)
 * Copyright (c) 2024 - present, Bereket Engida
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of
 * this software and associated documentation files (the "Software"), to deal in
 * the Software without restriction, including without limitation the rights to
 * use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 * the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
 * FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
 * IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
 * DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
 * ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
 * DEALINGS IN THE SOFTWARE.
 */
"use node";

import { classifyHost } from "@better-auth/core/utils/host";
import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";
import { lookup } from "node:dns/promises";
import type { IncomingMessage } from "node:http";
import { request } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import {
  containsRefusedProtectedFetchAddress,
  isRefusedProtectedFetchAddress,
} from "@/convex/lib/protectedFetchAddress";
import { shouldNeverHappen } from "@/shared/defects";

const BODY_FORBIDDEN_RESPONSE_STATUSES = new Set([204, 205, 304]);

const MAX_OUTSTANDING_DNS_LOOKUPS = 16;

const PUBLIC_ADDRESS_MESSAGE = "metadata hostname must resolve only to public-routable addresses";

const NO_DNS_ADDRESSES_MESSAGE = "metadata hostname returned no DNS addresses";

type ResolvedAddress = {
  readonly address: string;
  readonly family: number;
};

let outstandingDNSLookups = 0;

function lookupWithAbort(
  hostname: string,
  signal: AbortSignal | null | undefined,
): Promise<ResolvedAddress[]> {
  if (outstandingDNSLookups >= MAX_OUTSTANDING_DNS_LOOKUPS) {
    return Promise.reject(
      Object.assign(new TypeError("metadata DNS lookup limit exceeded"), {
        code: "ERR_CIMD_DNS_LOOKUP_LIMIT",
      }),
    );
  }

  outstandingDNSLookups += 1;

  let lookupPromise: Promise<ResolvedAddress[]>;

  try {
    lookupPromise = lookup(hostname, { all: true, order: "verbatim" });
  } catch (cause) {
    outstandingDNSLookups -= 1;

    return Promise.reject(
      cause instanceof Error ? cause : new TypeError("metadata DNS lookup failed", { cause }),
    );
  }

  const countedLookup = lookupPromise.finally(() => {
    outstandingDNSLookups -= 1;
  });

  if (!signal) return countedLookup;

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      reject(
        Object.assign(
          new TypeError("metadata DNS lookup aborted", {
            cause: signal.reason,
          }),
          { code: "ERR_CIMD_DNS_LOOKUP_ABORTED" },
        ),
      );
    };

    signal.addEventListener("abort", onAbort, { once: true });

    if (signal.aborted) onAbort();

    countedLookup.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

function responseHeaders(headers: NodeJS.Dict<string | string[]>): Headers {
  const result = new Headers();

  for (const [name, value] of Object.entries(headers)) {
    if (Array.isArray(value)) {
      for (const item of value) result.append(name, item);
    } else if (value !== undefined) {
      result.append(name, value);
    }
  }

  return result;
}

function responseBody(response: IncomingMessage): BodyInit {
  const body = Readable.toWeb(response);

  if (body instanceof ReadableStream) return body;

  return shouldNeverHappen("metadata response was not a web stream");
}

function requestAborted(cause: Error): Error {
  return Object.assign(new Error("metadata request aborted", { cause }), {
    name: "AbortError",
    code: "ERR_CIMD_REQUEST_ABORTED",
  });
}

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new DOMException("Aborted", "AbortError");
}

/** Node `ClientMetadataResourceFetch` that restricts requests to `GET`/`HEAD` over HTTPS, pins DNS resolution to public-routable addresses, and rejects protocol upgrades. */
export const fetchProtectedHttpsResource: ClientMetadataResourceFetch = async (input, init) => {
  const webRequest = new Request(input, init);
  const url = new URL(webRequest.url);

  if (url.protocol !== "https:") throw new TypeError("CIMD Node transport requires an HTTPS URL");

  if (webRequest.method !== "GET" && webRequest.method !== "HEAD") {
    throw new TypeError("CIMD Node transport supports only GET and HEAD");
  }

  const signal = init?.signal ?? (input instanceof Request ? input.signal : webRequest.signal);

  signal?.throwIfAborted();

  const literal = classifyHost(url.hostname);

  let addresses: ResolvedAddress[];

  if (literal.literal === "fqdn") {
    addresses = await lookupWithAbort(url.hostname, signal);

    if (addresses.length === 0) throw new TypeError(NO_DNS_ADDRESSES_MESSAGE);

    if (containsRefusedProtectedFetchAddress(addresses.map(({ address }) => address))) {
      throw new TypeError(PUBLIC_ADDRESS_MESSAGE);
    }
  } else {
    if (isRefusedProtectedFetchAddress(literal.canonical)) {
      throw new TypeError(PUBLIC_ADDRESS_MESSAGE);
    }

    addresses = [
      {
        address: literal.canonical,
        family: literal.literal === "ipv6" ? 6 : 4,
      },
    ];
  }

  const [pinnedAddress] = addresses;

  if (!pinnedAddress) shouldNeverHappen("Expected an address to pin the metadata request to");

  const requestHeaders = Object.fromEntries(webRequest.headers.entries());

  requestHeaders.host = url.host;

  return await new Promise((resolve, reject) => {
    const request$1 = request(
      url,
      {
        agent: false,
        headers: requestHeaders,
        method: webRequest.method,
        servername: isIP(url.hostname.replaceAll(/^\[|\]$/g, "")) === 0 ? url.hostname : undefined,
        signal,
        lookup: (_hostname, options, callback) => {
          if (options.all) callback(null, addresses);
          else callback(null, pinnedAddress.address, pinnedAddress.family);
        },
      },
      (response) => {
        const status = response.statusCode ?? 500;

        const body =
          webRequest.method === "HEAD" || BODY_FORBIDDEN_RESPONSE_STATUSES.has(status)
            ? null
            : responseBody(response);

        if (body === null) response.resume();

        try {
          resolve(
            new Response(body, {
              headers: responseHeaders(response.headers),
              status,
              statusText: response.statusMessage,
            }),
          );
        } catch (cause) {
          response.destroy();
          reject(
            cause instanceof Error
              ? cause
              : new TypeError("metadata response construction failed", { cause }),
          );
        }
      },
    );

    request$1.once("error", (error) => {
      reject(signal?.aborted ? requestAborted(error) : error);
    });

    request$1.once("upgrade", (response, socket) => {
      response.destroy();
      socket.destroy();
      reject(new TypeError("metadata server answered with a protocol upgrade"));
    });

    request$1.once("close", () => {
      reject(
        signal?.aborted
          ? requestAborted(abortReason(signal))
          : new TypeError("metadata request closed before a response"),
      );
    });

    request$1.end();
  });
};
