import {
  DASHBOARD_PATH,
  EVENT_OVERVIEW,
  EVENT_SECTIONS,
  EVENTS_PATH,
  ORG_SECTIONS,
  SETTINGS_SECTIONS,
  sectionForPath,
} from "@/components/shell/dashboard-sections";
import { accessHasPermission, type CurrentAccess, type Permission } from "@/shared/permissions";

const UNKNOWN_ROUTE_PERMISSION: Permission = "org:manage";

function normalizePathname(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/u, "");

  return trimmed.length > 0 ? trimmed : "/";
}

export function dashboardHomeForAccess(access: CurrentAccess): "/dashboard" | "/dashboard/events" {
  return accessHasPermission(access, "analytics:read") ? "/dashboard" : "/dashboard/events";
}

export function dashboardRedirectForAccess(pathname: string, access: CurrentAccess): string | null {
  const normalized = normalizePathname(pathname);

  const underDashboard =
    normalized === DASHBOARD_PATH || normalized.startsWith(`${DASHBOARD_PATH}/`);

  const orgPath = normalized.slice(DASHBOARD_PATH.length + 1);
  const orgSection = underDashboard ? sectionForPath(ORG_SECTIONS, orgPath) : undefined;

  function allows(permission: Permission | undefined): boolean {
    return permission === undefined || accessHasPermission(access, permission);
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

    const section = sectionForPath(EVENT_SECTIONS, rest.slice(slashIndex + 1));

    return allows(section?.permission ?? UNKNOWN_ROUTE_PERMISSION) ? null : EVENTS_PATH;
  }

  if (orgSection.segment === "settings") {
    const section = sectionForPath(SETTINGS_SECTIONS, orgPath.slice("settings/".length));
    const permission = section ? section.permission : orgSection.permission;

    return allows(permission) ? null : EVENTS_PATH;
  }

  return allows(orgSection.permission) ? null : EVENTS_PATH;
}
