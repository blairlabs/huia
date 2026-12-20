import { memoryAdapter } from "better-auth/adapters/memory";
import { APIError } from "better-auth/api";
import { ConvexError } from "convex/values";
import { expect, test } from "vite-plus/test";
import {
  GRANT_REVOKED_DURING_ISSUE,
  refuseGrantsRevokedDuringIssue,
} from "@/convex/lib/oauthGrantIssuance";

const adapter = refuseGrantsRevokedDuringIssue((options) => ({
  ...memoryAdapter({})(options),
  create: () => Promise.reject(new ConvexError(GRANT_REVOKED_DURING_ISSUE)),
}))({});

test("a refused authorization code stores no row, so authorize redirects the app with an error", async () => {
  await expect(
    adapter.create({ model: "verification", data: { identifier: "code" } }),
  ).resolves.toBeNull();
});

test("a refused refresh token fails the token request with invalid_grant", async () => {
  const refused = adapter.create({ model: "oauthRefreshToken", data: { token: "refresh" } });

  await expect(refused).rejects.toBeInstanceOf(APIError);
  await expect(refused).rejects.toMatchObject({ body: { error: "invalid_grant" } });
});
