import { expect, test } from "vite-plus/test";
import { isMcpServerPath } from "@/shared/mcp";

test("the Allow AI assistants switch covers the OAuth server, not sign-in through the organisation's SSO", () => {
  expect(isMcpServerPath("/api/auth/oauth2/authorize")).toBe(true);
  expect(isMcpServerPath("/api/auth/oauth2/get-consents")).toBe(true);
  expect(isMcpServerPath("/api/auth/.well-known/oauth-authorization-server")).toBe(true);
  expect(isMcpServerPath("/.well-known/oauth-protected-resource/mcp")).toBe(true);
  expect(isMcpServerPath("/api/auth/oauth2/callback/oidc")).toBe(false);
  expect(isMcpServerPath("/api/auth/oauth2/link")).toBe(false);
  expect(isMcpServerPath("/api/auth/sign-in/email")).toBe(false);
});
