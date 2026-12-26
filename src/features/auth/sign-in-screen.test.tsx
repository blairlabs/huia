import { convexQuery } from "@convex-dev/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { renderToString } from "react-dom/server";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";

vi.stubEnv("VITE_APP_URL", "http://localhost:3000");

vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");

const { SignInScreen } = await import("@/features/auth/sign-in-screen");

let convex: ConvexReactClient | undefined;

afterEach(async () => {
  await convex?.close();
});

/** Auth state of a provider that is still asking whether the visitor has a session. */
function useLoadingAuth() {
  return { isLoading: true, isAuthenticated: false, fetchAccessToken: () => Promise.resolve(null) };
}

/** Renders the sign-in screen on the server while auth state is still loading, as every server render does. */
async function renderWhileAuthLoads({ signedOut }: { signedOut: boolean }) {
  convex = new ConvexReactClient("https://example.convex.cloud");
  const queryClient = new QueryClient();
  queryClient.setQueryData(convexQuery(api.auth.signInOptions, {}).queryKey, { oidc: null });

  const root = createRootRoute();

  const login = createRoute({
    getParentRoute: () => root,
    path: "/login",
    component: () => (
      <SignInScreen
        redirectError={undefined}
        continuesAuthorization={false}
        signedOut={signedOut}
      />
    ),
  });

  const router = createRouter({
    routeTree: root.addChildren([login]),
    isServer: true,
    history: createMemoryHistory({ initialEntries: ["/login"] }),
  });

  await router.load();

  return renderToString(
    <QueryClientProvider client={queryClient}>
      <ConvexProviderWithAuth client={convex} useAuth={useLoadingAuth}>
        <RouterProvider router={router} />
      </ConvexProviderWithAuth>
    </QueryClientProvider>,
  );
}

test("the server renders the sign-in form for a visitor without a session cookie, with inputs that accept text and a button that waits for hydration", async () => {
  const html = await renderWhileAuthLoads({ signedOut: true });

  expect(html).toContain("Sign in with password");
  expect(html.match(/<input[^>]*>/g)).toHaveLength(2);
  expect(html).not.toMatch(/<input[^>]* (?:disabled|name|value)=/);
  expect(html).toMatch(/<button[^>]* disabled=""[^>]*>Sign in with password/);
  expect(html).not.toContain("Loading sign-in");
});

test("a visitor with a session cookie sees the loading state, not the form, until auth state loads", async () => {
  const html = await renderWhileAuthLoads({ signedOut: false });

  expect(html).toContain("Loading sign-in");
  expect(html).not.toContain("Sign in with password");
});
