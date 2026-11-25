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
  TicketPercentIcon,
  UserIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import type { NavItem } from "@/components/shell/nav-types";
import type { Permission } from "@/shared/permissions";

export type DashboardPage = {
  readonly segment: string;
  readonly label: string;
};

export type DashboardSection = {
  readonly segment: string;
  readonly label: string;
  readonly breadcrumbLabel?: string;
  readonly icon: LucideIcon;
  readonly permission?: Permission;
  readonly exact?: boolean;
  readonly nested?: boolean;
  readonly pages?: readonly DashboardPage[];
};

export const DASHBOARD_PATH = "/dashboard";
export const EVENTS_PATH = "/dashboard/events";
export const SETTINGS_PATH = "/dashboard/settings";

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
  { segment: "account", label: "Account", icon: UserIcon },
];

export const EVENT_OVERVIEW: DashboardSection = {
  segment: "",
  label: "Overview",
  icon: LayoutDashboardIcon,
  exact: true,
  permission: "analytics:read",
};

export const EVENT_SECTIONS: readonly DashboardSection[] = [
  EVENT_OVERVIEW,
  {
    segment: "participants",
    label: "Participants",
    icon: UsersIcon,
    permission: "participants:read",
  },
  { segment: "payments", label: "Payments", icon: ReceiptIcon, permission: "payments:read" },
  { segment: "waitlist", label: "Waitlist", icon: HourglassIcon, permission: "waitlist:manage" },
  {
    segment: "communications",
    label: "Communications",
    icon: MailIcon,
    nested: true,
    permission: "campaigns:manage",
  },
  {
    segment: "discounts",
    label: "Discounts",
    breadcrumbLabel: "Discount codes",
    icon: TicketPercentIcon,
    permission: "discounts:manage",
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
      { segment: "waitlist", label: "Waitlist" },
      { segment: "registration", label: "Registration" },
      { segment: "check-in", label: "Check-in" },
    ],
  },
];

function firstSegment(path: string): string {
  return path.split("/")[0] ?? "";
}

function joinPath(parentPath: string, segment: string): string {
  return segment === "" ? parentPath : `${parentPath}/${segment}`;
}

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

export function labelForSegment(
  entries: readonly DashboardPage[],
  segment: string,
): string | undefined {
  return entries.find((entry) => entry.segment === segment)?.label;
}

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

export function visibleNavItems(
  sections: readonly DashboardSection[],
  parentPath: string,
  can: (permission: Permission) => boolean,
): NavItem[] {
  return sections.flatMap((section) => {
    if (section.permission !== undefined && !can(section.permission)) return [];

    const to = joinPath(parentPath, section.segment);

    return {
      label: section.label,
      to,
      icon: section.icon,
      exact: section.exact,
      items: section.pages?.map((page) => ({
        label: page.label,
        to: joinPath(to, page.segment),
      })),
    };
  });
}
