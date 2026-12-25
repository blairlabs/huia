import {
  DASHBOARD_PATH,
  EVENT_OVERVIEW,
  EVENT_SECTIONS,
  EVENTS_PATH,
  ORG_SECTIONS,
  SETTINGS_PATH,
  SETTINGS_SECTIONS,
  isSectionVisible,
  sectionForPath,
  visibleNavItems,
} from "@/components/shell/dashboard-sections";
import type { DashboardSection, SectionOrg } from "@/components/shell/dashboard-sections";
import { accessHasPermission } from "@/shared/permissions";
import type { CurrentAccess, Permission } from "@/shared/permissions";

const UNKNOWN_ROUTE_PERMISSION: Permission = "org:manage";

function normalizePathname(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/u, "");

  return trimmed.length > 0 ? trimmed : "/";
}

/** Return the default landing route for the caller's Membership access (`/dashboard` when `analytics:read` is granted, otherwise `/dashboard/events`). */
export function dashboardHomeForAccess(
  access: CurrentAccess | undefined,
): "/dashboard" | "/dashboard/events" {
  return accessHasPermission(access, "analytics:read") ? "/dashboard" : "/dashboard/events";
}

/** Return a fallback dashboard path when `access` or `org` section visibility forbids `pathname`, or `null` when the route is permitted. */
export function dashboardRedirectForAccess(
  pathname: string,
  access: CurrentAccess,
  org?: SectionOrg | null,
): string | null {
  const normalized = normalizePathname(pathname);

  const underDashboard =
    normalized === DASHBOARD_PATH || normalized.startsWith(`${DASHBOARD_PATH}/`);

  const orgPath = normalized.slice(DASHBOARD_PATH.length + 1);
  const orgSection = underDashboard ? sectionForPath(ORG_SECTIONS, orgPath) : undefined;

  function can(permission: Permission): boolean {
    return accessHasPermission(access, permission);
  }

  function allows(permission: Permission | undefined): boolean {
    return permission === undefined || can(permission);
  }

  if (orgSection === undefined) {
    return allows(UNKNOWN_ROUTE_PERMISSION) ? null : EVENTS_PATH;
  }

  if (orgSection.segment === "") return allows(orgSection.permission) ? null : EVENTS_PATH;

  if (orgSection.segment === "events") {
    if (orgPath === "events") return allows(orgSection.permission) ? null : DASHBOARD_PATH;

    const rest = orgPath.slice("events/".length);
    const slashIndex = rest.indexOf("/");

    if (slashIndex === -1) {
      return allows(EVENT_OVERVIEW.permission) ? null : `${EVENTS_PATH}/${rest}/check-in`;
    }

    return allows(eventSectionPermission(rest.slice(slashIndex + 1))) ? null : EVENTS_PATH;
  }

  if (orgSection.segment === "settings") {
    const section = sectionForPath(SETTINGS_SECTIONS, orgPath.slice("settings/".length));
    const permission = section ? section.permission : orgSection.permission;

    if (!allows(permission)) return EVENTS_PATH;

    if (section && org !== undefined && !isSectionVisible(section, can, org)) {
      return visibleNavItems(SETTINGS_SECTIONS, SETTINGS_PATH, can, org)[0]?.to ?? EVENTS_PATH;
    }

    return null;
  }

  return allows(orgSection.permission) ? null : EVENTS_PATH;
}

function eventSectionPermission(sectionPath: string): Permission {
  const section = sectionForPath(EVENT_SECTIONS, sectionPath);

  if (!section) return UNKNOWN_ROUTE_PERMISSION;

  return pagePermission(section, sectionPath) ?? section.permission ?? UNKNOWN_ROUTE_PERMISSION;
}

function pagePermission(section: DashboardSection, sectionPath: string): Permission | undefined {
  if (section.pages === undefined) return undefined;

  const pagePath = pagePathForSection(sectionPath, section.segment);

  if (pagePath === undefined) return undefined;

  const page = section.pages.find((entry) => pageMatches(entry.segment, pagePath));

  return page?.permission;
}

function pagePathForSection(sectionPath: string, segment: string): string | undefined {
  if (sectionPath === segment) return "";

  const prefix = `${segment}/`;

  if (!sectionPath.startsWith(prefix)) return undefined;

  return sectionPath.slice(prefix.length);
}

function pageMatches(segment: string, pagePath: string): boolean {
  return segment === pagePath || (segment !== "" && pagePath.startsWith(`${segment}/`));
}
