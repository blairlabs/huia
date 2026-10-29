import type { IconSvgElement } from "@hugeicons/react";

export type NavItem = {
  label: string;
  to: string;
  icon: IconSvgElement;
  exact?: boolean;
};
