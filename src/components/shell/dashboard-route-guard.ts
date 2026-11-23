import { accessHasPermission, type CurrentAccess, type Permission } from "@/shared/permissions";

function normalizePathname(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/u, "");

  return trimmed.length > 0 ? trimmed : "/";
}

function requiredPermissionForEventSection(section: string): Permission {
  if (section === "check-in") return "check-in:read";

  if (section === "participants") return "participants:read";

  if (section === "payments") return "payments:read";

  if (section === "waitlist") return "waitlist:manage";

  if (section === "discounts") return "discounts:manage";

  if (section === "printables") return "printables:manage";

  if (section === "communications" || section.startsWith("communications/")) {
    return "campaigns:manage";
  }

  if (section === "settings" || section.startsWith("settings/")) {
    return "events:manage";
  }

  return "org:manage";
}

export function dashboardHomeForAccess(access: CurrentAccess): "/dashboard" | "/dashboard/events" {
  return accessHasPermission(access, "analytics:read") ? "/dashboard" : "/dashboard/events";
}

export function dashboardRedirectForAccess(pathname: string, access: CurrentAccess): string | null {
  const normalized = normalizePathname(pathname);

  if (normalized === "/dashboard") {
    return accessHasPermission(access, "analytics:read") ? null : "/dashboard/events";
  }

  if (normalized === "/dashboard/events") {
    return accessHasPermission(access, "events:read") ? null : "/dashboard";
  }

  if (normalized === "/dashboard/access") {
    return accessHasPermission(access, "access:manage") ? null : "/dashboard/events";
  }

  if (normalized === "/dashboard/settings/account") return null;

  if (normalized === "/dashboard/settings/notifications") {
    return accessHasPermission(access, "notifications:manage") ? null : "/dashboard/events";
  }

  if (normalized.startsWith("/dashboard/settings/notifications/")) {
    return accessHasPermission(access, "notifications:manage") ? null : "/dashboard/events";
  }

  if (normalized === "/dashboard/settings" || normalized.startsWith("/dashboard/settings/")) {
    return accessHasPermission(access, "org:manage") ? null : "/dashboard/events";
  }

  if (normalized.startsWith("/dashboard/events/")) {
    const rest = normalized.slice("/dashboard/events/".length);
    const slashIndex = rest.indexOf("/");

    if (slashIndex === -1) {
      return accessHasPermission(access, "analytics:read")
        ? null
        : `/dashboard/events/${rest}/check-in`;
    }

    const section = rest.slice(slashIndex + 1);
    const permission = requiredPermissionForEventSection(section);

    return accessHasPermission(access, permission) ? null : "/dashboard/events";
  }

  return accessHasPermission(access, "org:manage") ? null : "/dashboard/events";
}
