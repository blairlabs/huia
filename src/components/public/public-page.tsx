import type { ReactNode } from "react";
import { orgAccentCss } from "@/lib/org-accent";

/**
 * Wraps a public page in the organisation's accent tokens. The accent cascades to every
 * primary button, focus ring, and link inside.
 */
export function PublicPage({
  org,
  children,
}: {
  org?: { accentColor?: string | null } | null;
  children: ReactNode;
}) {
  const css = org ? orgAccentCss(org) : null;

  return (
    <div data-org-accent>
      {css ? <style>{css}</style> : null}
      {children}
    </div>
  );
}
