import { Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { OidcIssuerUrlError, findOidcProvider, oidcDiscoveryUrl } from "@/convex/lib/oidc";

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
    issuerEnvName: "AUTHENTIK_ISSUER",
    clientId: "huia",
    clientSecret: undefined,
    name: "SSO",
  });
});

test("the OIDC names win over the Authentik names", () => {
  vi.stubEnv("AUTHENTIK_ISSUER", "https://old.example.com/");
  vi.stubEnv("AUTHENTIK_CLIENT_ID", "old");
  vi.stubEnv("OIDC_ISSUER", "https://sso.example.com/");
  vi.stubEnv("OIDC_CLIENT_ID", "huia");
  vi.stubEnv("OIDC_CLIENT_SECRET", "secret");
  vi.stubEnv("OIDC_NAME", "Example SSO");

  expect(findOidcProvider()).toEqual({
    issuer: "https://sso.example.com/",
    issuerEnvName: "OIDC_ISSUER",
    clientId: "huia",
    clientSecret: "secret",
    name: "Example SSO",
  });
});

test("the discovery document sits under the issuer path, with or without a trailing slash", () => {
  for (const issuer of [
    "https://sso.example.com/application/o/huia/",
    "https://sso.example.com/application/o/huia",
  ]) {
    expect(oidcDiscoveryUrl({ issuer, issuerEnvName: "OIDC_ISSUER" })).toEqual(
      Result.succeed("https://sso.example.com/application/o/huia/.well-known/openid-configuration"),
    );
  }
});

test("an issuer that is not an absolute URL is a typed error naming its environment variable", () => {
  const discovery = oidcDiscoveryUrl({
    issuer: "sso.example.com",
    issuerEnvName: "AUTHENTIK_ISSUER",
  });

  const failure = Result.isFailure(discovery) ? discovery.failure : null;

  expect(failure).toBeInstanceOf(OidcIssuerUrlError);
  expect(failure).toMatchObject({
    operation: "oidcDiscoveryUrl",
    reason: "InvalidUrl",
    envName: "AUTHENTIK_ISSUER",
    message: expect.stringContaining("AUTHENTIK_ISSUER is not a valid URL"),
  });
  expect(failure?.cause).toBeInstanceOf(TypeError);
});
