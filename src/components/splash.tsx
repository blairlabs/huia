import { Brand } from "@/components/brand";

/**
 * Full-screen branded loading state for routes that can't show app chrome
 * before auth resolves (landing redirect, login, sign-up). Preferred over a
 * bare "Loading…" so the first paint is recognisably the product.
 */
export function Splash() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6">
      <Brand to="/home" />
      <div
        aria-label="Loading"
        role="status"
        className="size-5 animate-spin rounded-full border-2 border-muted border-t-foreground"
      />
    </div>
  );
}
