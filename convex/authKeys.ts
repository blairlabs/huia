import * as Effect from "effect/Effect";
import { internalAction } from "@/convex/_generated/server";
import { createAuth } from "@/convex/auth";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { casesHandled } from "@/shared/defects";

/**
 * Fetch the latest Better Auth JWKS key set.
 *
 * This module is separate from `auth.ts`, which the Better Auth adapter bundles, because `runConvexAction` pulls in `effect/http`.
 *
 * @throws {Error} A defect from `createAuth` when the static `JWKS` does not list signing keys.
 */
export const getLatestJwks = internalAction({
  args: {},
  handler: async (ctx) =>
    await runConvexAction(
      Effect.promise(() => createAuth(ctx).api.getLatestJwks()),
      casesHandled,
    ),
});

/**
 * Rotate Better Auth JWT signing keys.
 *
 * @throws {Error} A defect from `createAuth` when the static `JWKS` does not list signing keys.
 */
export const rotateKeys = internalAction({
  args: {},
  handler: async (ctx) =>
    await runConvexAction(
      Effect.promise(() => createAuth(ctx).api.rotateKeys()),
      casesHandled,
    ),
});
