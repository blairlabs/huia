import type { LucideIcon } from "lucide-react";

export type NavSubItem = {
  label: string;
  to: string;
};

export type NavItem = {
  label: string;
  to: string;
  icon: LucideIcon;
  exact?: boolean;
  items?: NavSubItem[];
};
