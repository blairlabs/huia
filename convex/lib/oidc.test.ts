import { afterEach, expect, test, vi } from "vite-plus/test";
import { findOidcProvider, oidcDiscoveryUrl } from "@/convex/lib/oidc";

afterEach(() => {
  vi.unstubAllEnvs();
});

test("without an issuer and client id, single sign-on is off", () => {
  vi.stubEnv("OIDC_ISSUER", "https://sso.example.com/application/o/huia/");

  expect(findOidcProvider()).toBeNull();
});

test("the Authentik names still configure single sign-on", () => {
  vi.stubEnv("AUTHENTIK_ISSUER", "https://sso.example.com/application/o/huia/");
  vi.stubEnv("AUTHENTIK_CLIENT_ID", "huia");

  expect(findOidcProvider()).toEqual({
    issuer: "https://sso.example.com/application/o/huia/",
    clientId: "huia",
    clientSecret: undefined,
    name: "Single sign-on",
  });
});

test("the OIDC names win over the Authentik names", () => {
  vi.stubEnv("AUTHENTIK_ISSUER", "https://old.example.com/");
  vi.stubEnv("AUTHENTIK_CLIENT_ID", "old");
  vi.stubEnv("OIDC_ISSUER", "https://sso.example.com/");
  vi.stubEnv("OIDC_CLIENT_ID", "huia");
  vi.stubEnv("OIDC_CLIENT_SECRET", "secret");
  vi.stubEnv("OIDC_NAME", "UOACYS");

  expect(findOidcProvider()).toEqual({
    issuer: "https://sso.example.com/",
    clientId: "huia",
    clientSecret: "secret",
    name: "UOACYS",
  });
});

test("the discovery document sits under the issuer path, with or without a trailing slash", () => {
  expect(oidcDiscoveryUrl("https://sso.example.com/application/o/huia/")).toBe(
    "https://sso.example.com/application/o/huia/.well-known/openid-configuration",
  );
  expect(oidcDiscoveryUrl("https://sso.example.com/application/o/huia")).toBe(
    "https://sso.example.com/application/o/huia/.well-known/openid-configuration",
  );
});
