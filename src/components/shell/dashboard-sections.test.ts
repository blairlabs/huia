import { describe, expect, it } from "vite-plus/test";
import {
  DASHBOARD_PATH,
  EVENT_SECTIONS,
  EVENTS_PATH,
  ORG_SECTIONS,
  SETTINGS_PATH,
  SETTINGS_SECTIONS,
  labelForSegment,
  sectionForPath,
  settingsPageLabel,
  visibleNavItems,
} from "@/components/shell/dashboard-sections";
import { accessHasPermission, type CurrentAccess, type Permission } from "@/shared/permissions";

const admin: CurrentAccess = { kind: "member", role: "admin" };
const helper: CurrentAccess = { kind: "member", role: "helper" };

function canFor(access: CurrentAccess): (permission: Permission) => boolean {
  return (permission) => accessHasPermission(access, permission);
}

describe("dashboard sections", () => {
  it("builds the event sidebar in registry order with settings pages as sub-items", () => {
    const items = visibleNavItems(EVENT_SECTIONS, `${EVENTS_PATH}/evt_1`, canFor(admin));

    expect(items.map((item) => item.label)).toEqual([
      "Overview",
      "Participants",
      "Payments",
      "Waitlist",
      "Communications",
      "Discounts",
      "Badges",
      "Check-in",
      "Settings",
    ]);

    expect(items[0]).toMatchObject({ to: `${EVENTS_PATH}/evt_1`, exact: true });
    expect(items[7]?.to).toBe(`${EVENTS_PATH}/evt_1/check-in`);

    expect(items[8]?.items).toEqual([
      { label: "General", to: `${EVENTS_PATH}/evt_1/settings` },
      { label: "Lifecycle", to: `${EVENTS_PATH}/evt_1/settings/lifecycle` },
      { label: "Pricing", to: `${EVENTS_PATH}/evt_1/settings/pricing` },
      { label: "Waitlist", to: `${EVENTS_PATH}/evt_1/settings/waitlist` },
      { label: "Registration", to: `${EVENTS_PATH}/evt_1/settings/registration` },
      { label: "Check-in", to: `${EVENTS_PATH}/evt_1/settings/check-in` },
    ]);
  });

  it("shows helpers only the sections their permissions allow", () => {
    const eventItems = visibleNavItems(EVENT_SECTIONS, `${EVENTS_PATH}/evt_1`, canFor(helper));
    const orgItems = visibleNavItems(ORG_SECTIONS, DASHBOARD_PATH, canFor(helper));
    const settingsItems = visibleNavItems(SETTINGS_SECTIONS, SETTINGS_PATH, canFor(helper));

    expect(eventItems.map((item) => item.label)).toEqual(["Check-in"]);
    expect(orgItems.map((item) => item.to)).toEqual([EVENTS_PATH]);
    expect(settingsItems.map((item) => item.to)).toEqual([`${SETTINGS_PATH}/account`]);
  });

  it("builds the organisation and settings sidebars", () => {
    expect(visibleNavItems(ORG_SECTIONS, DASHBOARD_PATH, canFor(admin)).map((i) => i.to)).toEqual([
      DASHBOARD_PATH,
      EVENTS_PATH,
      `${DASHBOARD_PATH}/access`,
      SETTINGS_PATH,
    ]);

    const settings = visibleNavItems(SETTINGS_SECTIONS, SETTINGS_PATH, canFor(admin));

    expect(settings.map((item) => item.to)).toEqual([
      SETTINGS_PATH,
      `${SETTINGS_PATH}/notifications`,
      `${SETTINGS_PATH}/audit-log`,
      `${SETTINGS_PATH}/account`,
    ]);

    expect(settings[0]?.items?.map((page) => page.to)).toEqual([
      SETTINGS_PATH,
      `${SETTINGS_PATH}/branding`,
      `${SETTINGS_PATH}/links`,
      `${SETTINGS_PATH}/allowlist`,
    ]);
  });

  it("finds a section by the first segment of a path", () => {
    expect(sectionForPath(EVENT_SECTIONS, "settings/pricing")?.label).toBe("Settings");
    expect(sectionForPath(EVENT_SECTIONS, "check-in")?.label).toBe("Check-in");
    expect(sectionForPath(EVENT_SECTIONS, "communications/new")?.label).toBe("Communications");
    expect(sectionForPath(EVENT_SECTIONS, "check-in/unknown")).toBeUndefined();
    expect(sectionForPath(EVENT_SECTIONS, "nope")).toBeUndefined();
    expect(sectionForPath(SETTINGS_SECTIONS, "account/unknown")).toBeUndefined();
    expect(sectionForPath(SETTINGS_SECTIONS, "notifications/new")?.label).toBe("Notifications");
  });

  it("labels settings pages from sections and pages", () => {
    expect(settingsPageLabel("branding")).toBe("Branding");
    expect(settingsPageLabel("allowlist")).toBe("Allowlist");
    expect(settingsPageLabel("notifications")).toBe("Notifications");
    expect(settingsPageLabel("account")).toBe("Account");
    expect(settingsPageLabel("")).toBeUndefined();
    expect(settingsPageLabel("nope")).toBeUndefined();
    expect(labelForSegment([{ segment: "a", label: "A" }], "b")).toBeUndefined();
  });
});
