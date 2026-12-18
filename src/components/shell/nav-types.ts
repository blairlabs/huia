import type { LucideIcon } from "lucide-react";

/** Leaf link rendered inside a collapsible sidebar navigation group. */
export type NavSubItem = {
  label: string;
  to: string;
};

/** Top-level sidebar navigation entry with an icon, target route, optional nested links, and prefix-matching control via `exact`. */
export type NavItem = {
  label: string;
  to: string;
  icon: LucideIcon;
  exact?: boolean;
  items?: NavSubItem[];
};
