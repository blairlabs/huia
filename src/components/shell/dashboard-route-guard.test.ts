import { describe, expect, it } from "vite-plus/test";
import {
  dashboardHomeForAccess,
  dashboardRedirectForAccess,
} from "@/components/shell/dashboard-route-guard";
import type { CurrentAccess } from "@/shared/permissions";

const admin: CurrentAccess = { kind: "member", role: "admin" };
const helper: CurrentAccess = { kind: "member", role: "helper" };
const assistantsAllowedOrg = { allowAiAssistants: true };
const assistantsOffOrg = { allowAiAssistants: false };

describe("dashboard route guard", () => {
  it("routes admins to /dashboard and helpers to /dashboard/events", () => {
    expect(dashboardHomeForAccess(admin)).toBe("/dashboard");
    expect(dashboardHomeForAccess(helper)).toBe("/dashboard/events");
  });

  it("allows admins on every dashboard route", () => {
    const paths = [
      "/dashboard",
      "/dashboard/events",
      "/dashboard/access",
      "/dashboard/settings",
      "/dashboard/settings/branding",
      "/dashboard/settings/notifications",
      "/dashboard/settings/audit-log",
      "/dashboard/settings/ai-assistants",
      "/dashboard/settings/account",
      "/dashboard/events/evt_1",
      "/dashboard/events/evt_1/check-in",
      "/dashboard/events/evt_1/participants",
      "/dashboard/events/evt_1/payments",
      "/dashboard/events/evt_1/badges",
      "/dashboard/events/evt_1/communications/new",
      "/dashboard/events/evt_1/settings/pricing",
      "/dashboard/events/evt_1/settings/discounts",
      "/dashboard/events/evt_1/settings/check-in",
      "/dashboard/events/evt_1/discounts",
    ];

    for (const path of paths) {
      expect(dashboardRedirectForAccess(path, admin)).toBeNull();
    }
  });

  it("allows helpers only on events list, event check-in, AI assistants, and account settings", () => {
    expect(dashboardRedirectForAccess("/dashboard/events", helper)).toBeNull();
    expect(dashboardRedirectForAccess("/dashboard/events/evt_1/check-in", helper)).toBeNull();
    expect(dashboardRedirectForAccess("/dashboard/settings/ai-assistants", helper)).toBeNull();
    expect(dashboardRedirectForAccess("/dashboard/settings/account", helper)).toBeNull();
  });

  it("redirects helpers away from AI assistants settings when the org turns them off", () => {
    expect(
      dashboardRedirectForAccess("/dashboard/settings/ai-assistants", admin, assistantsAllowedOrg),
    ).toBeNull();
    expect(
      dashboardRedirectForAccess("/dashboard/settings/ai-assistants", admin, assistantsOffOrg),
    ).toBeNull();
    expect(dashboardRedirectForAccess("/dashboard/settings/ai-assistants", admin, null)).toBeNull();

    expect(
      dashboardRedirectForAccess("/dashboard/settings/ai-assistants", helper, assistantsAllowedOrg),
    ).toBeNull();
    expect(dashboardRedirectForAccess("/dashboard/settings/ai-assistants", helper, {})).toBeNull();
    expect(
      dashboardRedirectForAccess("/dashboard/settings/ai-assistants", helper, undefined),
    ).toBeNull();

    expect(
      dashboardRedirectForAccess("/dashboard/settings/ai-assistants", helper, assistantsOffOrg),
    ).toBe("/dashboard/settings/account");
    expect(dashboardRedirectForAccess("/dashboard/settings/ai-assistants", helper, null)).toBe(
      "/dashboard/settings/account",
    );
  });

  it("redirects helpers from overview and event overview to check-in destinations", () => {
    expect(dashboardRedirectForAccess("/dashboard", helper)).toBe("/dashboard/events");
    expect(dashboardRedirectForAccess("/dashboard/", helper)).toBe("/dashboard/events");
    expect(dashboardRedirectForAccess("/dashboard/events/evt_1", helper)).toBe(
      "/dashboard/events/evt_1/check-in",
    );
  });

  it("redirects helpers away from admin-only routes", () => {
    const adminOnlyPaths = [
      "/dashboard/access",
      "/dashboard/settings",
      "/dashboard/settings/branding",
      "/dashboard/settings/links",
      "/dashboard/settings/allowlist",
      "/dashboard/settings/notifications",
      "/dashboard/settings/audit-log",
      "/dashboard/settings/notifications/new",
      "/dashboard/events/evt_1/participants",
      "/dashboard/events/evt_1/payments",
      "/dashboard/events/evt_1/waitlist",
      "/dashboard/events/evt_1/discounts",
      "/dashboard/events/evt_1/settings/discounts",
      "/dashboard/events/evt_1/badges",
      "/dashboard/events/evt_1/communications",
      "/dashboard/events/evt_1/communications/new",
      "/dashboard/events/evt_1/settings",
      "/dashboard/events/evt_1/settings/pricing",
      "/dashboard/events/evt_1/settings/check-in",
    ];

    for (const path of adminOnlyPaths) {
      expect(dashboardRedirectForAccess(path, helper)).toBe("/dashboard/events");
    }
  });

  it("sends helpers away from unknown descendants of routes they may use", () => {
    const unknownPaths = [
      "/dashboard/events/evt_1/check-in/unknown",
      "/dashboard/settings/ai-assistants/unknown",
      "/dashboard/settings/account/unknown",
      "/dashboard/access/unknown",
      "/dashboard/events/evt_1/unknown",
      "/dashboard/settings/unknown",
      "/dashboardxsettings/account",
      "/dashboardx",
    ];

    for (const path of unknownPaths) {
      expect(dashboardRedirectForAccess(path, helper)).toBe("/dashboard/events");
    }
  });
});
