import type { ReactNode } from "react";
import { orgAccentCss } from "@/lib/org-accent";

/** Wrapper for a Public page that injects a document-wide `<style>` setting CSS variables for the Organisation's accent colour when present. */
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
