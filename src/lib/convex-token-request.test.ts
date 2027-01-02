// @vitest-environment happy-dom
import { CancelledError } from "@tanstack/react-query";
import { expect, test, vi } from "vite-plus/test";
import { fetchConvexToken } from "@/lib/convex-token-request";

test("of two requests made at once, the later one ends the earlier and gets its own answer", async () => {
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ token: "token" })));

  const earlier = fetchConvexToken("/api/auth/convex/token");
  const later = fetchConvexToken("/api/auth/convex/token");

  await expect(earlier).rejects.toBeInstanceOf(CancelledError);
  await expect(later.then((response) => response.json())).resolves.toEqual({ token: "token" });
});
