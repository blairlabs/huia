import {
  BadgeCheckIcon,
  BellIcon,
  Building2Icon,
  CalendarIcon,
  HourglassIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  MailIcon,
  PrinterIcon,
  ReceiptIcon,
  SettingsIcon,
  SparklesIcon,
  UserIcon,
  UsersIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { NavItem } from "@/components/shell/nav-types";
import { aiAssistantsAllowed } from "@/shared/mcp";
import type { Permission } from "@/shared/permissions";

/** Minimal Organisation shape required to evaluate dashboard section visibility rules. */
export type SectionOrg = {
  readonly allowAiAssistants?: boolean;
};

/** Sub-page entry under a dashboard section with its relative URL segment, label, and optional permission guard. */
export type DashboardPage = {
  readonly segment: string;
  readonly label: string;
  readonly permission?: Permission;
};

/** Navigation and routing metadata for a dashboard section, including permission and visibility rules and optional nested pages. */
export type DashboardSection = {
  readonly segment: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly permission?: Permission;
  readonly visible?: (org: SectionOrg | null, can: (permission: Permission) => boolean) => boolean;
  readonly exact?: boolean;
  readonly nested?: boolean;
  readonly pages?: readonly DashboardPage[];
};

/** Base route path for the Organisation dashboard. */
export const DASHBOARD_PATH = "/dashboard";

/** Route path for the dashboard Events list and parent prefix for Event routes. */
export const EVENTS_PATH = "/dashboard/events";

/** Base route path for Organisation and personal settings pages. */
export const SETTINGS_PATH = "/dashboard/settings";

/** Top-level sections in the Organisation dashboard sidebar and route hierarchy. */
export const ORG_SECTIONS: readonly DashboardSection[] = [
  {
    segment: "",
    label: "Overview",
    icon: LayoutDashboardIcon,
    exact: true,
    permission: "analytics:read",
  },
  {
    segment: "events",
    label: "Events",
    icon: CalendarIcon,
    nested: true,
    permission: "events:read",
  },
  { segment: "access", label: "Access", icon: UsersIcon, permission: "access:manage" },
  {
    segment: "settings",
    label: "Settings",
    icon: SettingsIcon,
    nested: true,
    permission: "org:manage",
  },
];

/** Navigation sections and sub-pages under `/dashboard/settings`. */
export const SETTINGS_SECTIONS: readonly DashboardSection[] = [
  {
    segment: "",
    label: "Organisation",
    icon: Building2Icon,
    permission: "org:manage",
    pages: [
      { segment: "", label: "General" },
      { segment: "branding", label: "Branding" },
      { segment: "links", label: "Links" },
      { segment: "allowlist", label: "Allowlist" },
    ],
  },
  {
    segment: "notifications",
    label: "Notifications",
    icon: BellIcon,
    nested: true,
    permission: "notifications:manage",
  },
  { segment: "audit-log", label: "Audit log", icon: HistoryIcon, permission: "audit-log:read" },
  {
    segment: "ai-assistants",
    label: "AI assistants",
    icon: SparklesIcon,
    visible: (org, can) => (org !== null && aiAssistantsAllowed(org)) || can("org:manage"),
  },
  { segment: "account", label: "Account", icon: UserIcon },
];

/** Event overview section definition requiring `analytics:read` and exact path matching. */
export const EVENT_OVERVIEW: DashboardSection = {
  segment: "",
  label: "Overview",
  icon: LayoutDashboardIcon,
  exact: true,
  permission: "analytics:read",
};

/** Event-scoped navigation sections and settings sub-pages under `/dashboard/events/$event`. */
export const EVENT_SECTIONS: readonly DashboardSection[] = [
  EVENT_OVERVIEW,
  {
    segment: "participants",
    label: "Participants",
    icon: UsersIcon,
    permission: "participants:read",
  },
  { segment: "waitlist", label: "Waitlist", icon: HourglassIcon, permission: "waitlist:manage" },
  { segment: "payments", label: "Payments", icon: ReceiptIcon, permission: "payments:read" },
  {
    segment: "communications",
    label: "Communications",
    icon: MailIcon,
    nested: true,
    permission: "campaigns:manage",
  },
  { segment: "badges", label: "Badges", icon: PrinterIcon, permission: "badges:manage" },
  { segment: "check-in", label: "Check-in", icon: BadgeCheckIcon, permission: "check-in:read" },
  {
    segment: "settings",
    label: "Settings",
    icon: SettingsIcon,
    permission: "events:manage",
    pages: [
      { segment: "", label: "General" },
      { segment: "lifecycle", label: "Lifecycle" },
      { segment: "pricing", label: "Pricing" },
      { segment: "discounts", label: "Discount codes", permission: "discounts:manage" },
      { segment: "registration", label: "Registration" },
      { segment: "waitlist", label: "Waitlist confirmation" },
      { segment: "check-in", label: "Check-in sessions" },
    ],
  },
];

function firstSegment(path: string): string {
  return path.split("/")[0] ?? "";
}

function joinPath(parentPath: string, segment: string): string {
  return segment === "" ? parentPath : `${parentPath}/${segment}`;
}

/** Find the matching section for a relative path by exact segment or by leading segment when the section is nested or has sub-pages. */
export function sectionForPath(
  sections: readonly DashboardSection[],
  path: string,
): DashboardSection | undefined {
  const segment = firstSegment(path);

  return sections.find(
    (section) =>
      section.segment === path ||
      (section.segment === segment && (section.nested === true || section.pages !== undefined)),
  );
}

/** Look up the display label for an exact segment in a list of pages, or return `undefined` when absent. */
export function labelForSegment(
  entries: readonly DashboardPage[],
  segment: string,
): string | undefined {
  return entries.find((entry) => entry.segment === segment)?.label;
}

/** Resolve the display label for a non-empty relative segment under `/dashboard/settings`, searching top-level sections then nested pages. */
export function settingsPageLabel(segment: string): string | undefined {
  if (segment === "") return undefined;

  return (
    labelForSegment(SETTINGS_SECTIONS, segment) ??
    labelForSegment(
      SETTINGS_SECTIONS.flatMap((section) => section.pages ?? []),
      segment,
    )
  );
}

/** Return whether a section is accessible for `can` and `org`, hiding sections with custom `visible` predicates while `org` is `undefined`. */
export function isSectionVisible(
  section: DashboardSection,
  can: (permission: Permission) => boolean,
  org?: SectionOrg | null,
): boolean {
  if (section.permission !== undefined && !can(section.permission)) return false;

  if (section.visible === undefined) return true;

  return org !== undefined && section.visible(org, can);
}

/** Build visible sidebar navigation items and permitted sub-pages under `parentPath`, returning `[]` until `org` loads when any section defines `visible`. */
export function visibleNavItems(
  sections: readonly DashboardSection[],
  parentPath: string,
  can: (permission: Permission) => boolean,
  org?: SectionOrg | null,
): NavItem[] {
  if (org === undefined && sections.some((section) => section.visible !== undefined)) return [];

  return sections.flatMap((section) => {
    if (!isSectionVisible(section, can, org)) return [];

    const to = joinPath(parentPath, section.segment);

    return {
      label: section.label,
      to,
      icon: section.icon,
      exact: section.exact,
      items: visiblePages(section.pages, can, to),
    };
  });
}

function visiblePages(
  pages: readonly DashboardPage[] | undefined,
  can: (permission: Permission) => boolean,
  parentPath: string,
): NavItem["items"] {
  if (pages === undefined) return undefined;

  const items: NonNullable<NavItem["items"]> = [];

  for (const page of pages) {
    if (page.permission !== undefined && !can(page.permission)) continue;

    items.push({ label: page.label, to: joinPath(parentPath, page.segment) });
  }

  return items.length > 0 ? items : undefined;
}

/** Return whether `pathname` belongs to `item`'s child links rather than a more specific sibling navigation item. */
export function navGroupContainsPath(
  pathname: string,
  item: NavItem,
  siblings: readonly NavItem[],
): boolean {
  const children = item.items;

  if (children === undefined || children.length === 0) return false;

  let matchedLength = -1;

  for (const child of children) {
    if (pathname === child.to || pathname.startsWith(`${child.to}/`)) {
      matchedLength = Math.max(matchedLength, child.to.length);
    }
  }

  if (matchedLength < 0) return false;

  for (const other of siblings) {
    if (other.to === item.to) continue;

    const otherMatches = pathname === other.to || pathname.startsWith(`${other.to}/`);

    if (otherMatches && other.to.length > matchedLength) return false;
  }

  return true;
}
