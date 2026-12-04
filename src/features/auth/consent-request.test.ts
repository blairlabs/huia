import { expect, test } from "vite-plus/test";
import { continuesAuthorization, parseConsentRequest } from "@/features/auth/consent-request";

const signed = new URLSearchParams({
  client_id: "abc",
  redirect_uri: "http://127.0.0.1:43123/callback",
  scope: "read manage offline_access",
  sig: "signature",
  ba_param: "client_id",
});

test("a signed consent request names its client, where it returns to and the MCP scopes it asks for", () => {
  expect(parseConsentRequest(`?${signed}`)).toEqual({
    clientId: "abc",
    redirectHost: "127.0.0.1:43123",
    scopes: ["read", "manage"],
  });
});

test("an unsigned or clientless query is not a consent request", () => {
  const unsigned = new URLSearchParams(signed);
  unsigned.delete("sig");

  const clientless = new URLSearchParams(signed);
  clientless.delete("client_id");

  expect(parseConsentRequest(`?${unsigned}`)).toBeNull();
  expect(parseConsentRequest(`?${clientless}`)).toBeNull();
});

test("a redirect URI that isn't a URL shows no host rather than a misleading one", () => {
  const custom = new URLSearchParams(signed);
  custom.set("redirect_uri", "not a url");

  expect(parseConsentRequest(`?${custom}`)?.redirectHost).toBeNull();
});

test("the sign-in page continues an authorization only when the query is signed", () => {
  expect(continuesAuthorization(`?${signed}`)).toBe(true);
  expect(continuesAuthorization("?sig=only")).toBe(false);
  expect(continuesAuthorization("?error=x")).toBe(false);
});
