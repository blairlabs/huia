import type { ReactNode } from "react";
import { orgAccentCss } from "@/lib/org-accent";

export function PublicPage({
  org,
  children,
}: {
  org?: { accentColor?: string | null } | null;
  children: ReactNode;
}) {
  const css = org ? orgAccentCss(org) : null;

  return (
    <div>
      {css ? <style>{css}</style> : null}
      {children}
    </div>
  );
}
