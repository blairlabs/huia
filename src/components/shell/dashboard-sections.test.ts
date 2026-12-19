import { describe, expect, it } from "vite-plus/test";
import {
  DASHBOARD_PATH,
  EVENT_SECTIONS,
  EVENTS_PATH,
  ORG_SECTIONS,
  SETTINGS_PATH,
  SETTINGS_SECTIONS,
  labelForSegment,
  navGroupContainsPath,
  sectionForPath,
  settingsPageLabel,
  visibleNavItems,
} from "@/components/shell/dashboard-sections";
import { accessHasPermission } from "@/shared/permissions";
import type { CurrentAccess, Permission } from "@/shared/permissions";

const admin: CurrentAccess = { kind: "member", role: "admin" };
const helper: CurrentAccess = { kind: "member", role: "helper" };
const assistantsAllowedOrg = { allowAiAssistants: true };
const assistantsOffOrg = { allowAiAssistants: false };

function canFor(access: CurrentAccess): (permission: Permission) => boolean {
  return (permission) => accessHasPermission(access, permission);
}

describe("dashboard sections", () => {
  it("builds the event sidebar in registry order with settings pages as sub-items", () => {
    const items = visibleNavItems(EVENT_SECTIONS, `${EVENTS_PATH}/evt_1`, canFor(admin));

    expect(items.map((item) => item.label)).toEqual([
      "Overview",
      "Participants",
      "Waitlist",
      "Payments",
      "Communications",
      "Badges",
      "Check-in",
      "Settings",
    ]);

    expect(items[0]).toMatchObject({ to: `${EVENTS_PATH}/evt_1`, exact: true });
    expect(items[6]?.to).toBe(`${EVENTS_PATH}/evt_1/check-in`);

    expect(items[7]?.items).toEqual([
      { label: "General", to: `${EVENTS_PATH}/evt_1/settings` },
      { label: "Lifecycle", to: `${EVENTS_PATH}/evt_1/settings/lifecycle` },
      { label: "Pricing", to: `${EVENTS_PATH}/evt_1/settings/pricing` },
      { label: "Discount codes", to: `${EVENTS_PATH}/evt_1/settings/discounts` },
      { label: "Registration", to: `${EVENTS_PATH}/evt_1/settings/registration` },
      { label: "Waitlist confirmation", to: `${EVENTS_PATH}/evt_1/settings/waitlist` },
      { label: "Check-in sessions", to: `${EVENTS_PATH}/evt_1/settings/check-in` },
    ]);
  });

  it("shows helpers only the sections their permissions allow", () => {
    const eventItems = visibleNavItems(EVENT_SECTIONS, `${EVENTS_PATH}/evt_1`, canFor(helper));
    const orgItems = visibleNavItems(ORG_SECTIONS, DASHBOARD_PATH, canFor(helper));

    const settingsItems = visibleNavItems(
      SETTINGS_SECTIONS,
      SETTINGS_PATH,
      canFor(helper),
      assistantsAllowedOrg,
    );

    expect(eventItems.map((item) => item.label)).toEqual(["Check-in"]);
    expect(orgItems.map((item) => item.to)).toEqual([EVENTS_PATH]);
    expect(settingsItems.map((item) => item.to)).toEqual([
      `${SETTINGS_PATH}/ai-assistants`,
      `${SETTINGS_PATH}/account`,
    ]);
  });

  it("builds the organisation and settings sidebars", () => {
    expect(visibleNavItems(ORG_SECTIONS, DASHBOARD_PATH, canFor(admin)).map((i) => i.to)).toEqual([
      DASHBOARD_PATH,
      EVENTS_PATH,
      `${DASHBOARD_PATH}/access`,
      SETTINGS_PATH,
    ]);

    const settings = visibleNavItems(
      SETTINGS_SECTIONS,
      SETTINGS_PATH,
      canFor(admin),
      assistantsAllowedOrg,
    );

    expect(settings.map((item) => item.to)).toEqual([
      SETTINGS_PATH,
      `${SETTINGS_PATH}/notifications`,
      `${SETTINGS_PATH}/audit-log`,
      `${SETTINGS_PATH}/ai-assistants`,
      `${SETTINGS_PATH}/account`,
    ]);

    expect(settings[0]?.items?.map((page) => page.to)).toEqual([
      SETTINGS_PATH,
      `${SETTINGS_PATH}/branding`,
      `${SETTINGS_PATH}/links`,
      `${SETTINGS_PATH}/allowlist`,
    ]);
  });

  it("hides AI assistants in settings nav only when disallowed and the person cannot manage the org", () => {
    const adminPaths = [
      SETTINGS_PATH,
      `${SETTINGS_PATH}/notifications`,
      `${SETTINGS_PATH}/audit-log`,
      `${SETTINGS_PATH}/ai-assistants`,
      `${SETTINGS_PATH}/account`,
    ];

    expect(
      visibleNavItems(SETTINGS_SECTIONS, SETTINGS_PATH, canFor(admin), assistantsAllowedOrg).map(
        (item) => item.to,
      ),
    ).toEqual(adminPaths);

    expect(
      visibleNavItems(SETTINGS_SECTIONS, SETTINGS_PATH, canFor(admin), assistantsOffOrg).map(
        (item) => item.to,
      ),
    ).toEqual(adminPaths);

    expect(
      visibleNavItems(SETTINGS_SECTIONS, SETTINGS_PATH, canFor(admin), null).map((item) => item.to),
    ).toEqual(adminPaths);

    expect(
      visibleNavItems(SETTINGS_SECTIONS, SETTINGS_PATH, canFor(helper), assistantsAllowedOrg).map(
        (item) => item.to,
      ),
    ).toEqual([`${SETTINGS_PATH}/ai-assistants`, `${SETTINGS_PATH}/account`]);

    expect(
      visibleNavItems(SETTINGS_SECTIONS, SETTINGS_PATH, canFor(helper), {}).map((item) => item.to),
    ).toEqual([`${SETTINGS_PATH}/ai-assistants`, `${SETTINGS_PATH}/account`]);

    expect(
      visibleNavItems(SETTINGS_SECTIONS, SETTINGS_PATH, canFor(helper), assistantsOffOrg).map(
        (item) => item.to,
      ),
    ).toEqual([`${SETTINGS_PATH}/account`]);

    expect(
      visibleNavItems(SETTINGS_SECTIONS, SETTINGS_PATH, canFor(helper), null).map(
        (item) => item.to,
      ),
    ).toEqual([`${SETTINGS_PATH}/account`]);
  });

  it("withholds settings nav items until the org is loaded so items do not shift", () => {
    expect(visibleNavItems(SETTINGS_SECTIONS, SETTINGS_PATH, canFor(helper), undefined)).toEqual(
      [],
    );
    expect(visibleNavItems(SETTINGS_SECTIONS, SETTINGS_PATH, canFor(admin), undefined)).toEqual([]);
  });

  it("opens a group for the landing, a child, and paths under a child", () => {
    const eventItems = visibleNavItems(EVENT_SECTIONS, `${EVENTS_PATH}/evt_1`, canFor(admin));
    const settings = eventItems.find((item) => item.label === "Settings");

    if (settings === undefined) throw new Error("Settings missing");

    expect(navGroupContainsPath(`${EVENTS_PATH}/evt_1`, settings, eventItems)).toBe(false);
    expect(navGroupContainsPath(`${EVENTS_PATH}/evt_1/settings`, settings, eventItems)).toBe(true);
    expect(
      navGroupContainsPath(`${EVENTS_PATH}/evt_1/settings/pricing`, settings, eventItems),
    ).toBe(true);
    expect(
      navGroupContainsPath(`${EVENTS_PATH}/evt_1/settings/discounts/extra`, settings, eventItems),
    ).toBe(true);
    expect(navGroupContainsPath(`${EVENTS_PATH}/evt_1/check-in`, settings, eventItems)).toBe(false);

    const settingsItems = visibleNavItems(
      SETTINGS_SECTIONS,
      SETTINGS_PATH,
      canFor(admin),
      assistantsAllowedOrg,
    );

    const organisation = settingsItems.find((item) => item.label === "Organisation");

    if (organisation === undefined) throw new Error("Organisation missing");

    expect(navGroupContainsPath(SETTINGS_PATH, organisation, settingsItems)).toBe(true);
    expect(navGroupContainsPath(`${SETTINGS_PATH}/branding`, organisation, settingsItems)).toBe(
      true,
    );
    expect(navGroupContainsPath(`${SETTINGS_PATH}/links/extra`, organisation, settingsItems)).toBe(
      true,
    );
    expect(
      navGroupContainsPath(`${SETTINGS_PATH}/notifications`, organisation, settingsItems),
    ).toBe(false);
    expect(
      navGroupContainsPath(`${SETTINGS_PATH}/notifications/new`, organisation, settingsItems),
    ).toBe(false);
    expect(
      navGroupContainsPath(`${SETTINGS_PATH}/ai-assistants`, organisation, settingsItems),
    ).toBe(false);
    expect(navGroupContainsPath(`${SETTINGS_PATH}/account`, organisation, settingsItems)).toBe(
      false,
    );
  });

  it("finds a section by the first segment of a path", () => {
    expect(sectionForPath(EVENT_SECTIONS, "settings/pricing")?.label).toBe("Settings");
    expect(sectionForPath(EVENT_SECTIONS, "check-in")?.label).toBe("Check-in");
    expect(sectionForPath(EVENT_SECTIONS, "communications/new")?.label).toBe("Communications");
    expect(sectionForPath(EVENT_SECTIONS, "check-in/unknown")).toBeUndefined();
    expect(sectionForPath(EVENT_SECTIONS, "nope")).toBeUndefined();
    expect(sectionForPath(SETTINGS_SECTIONS, "ai-assistants")?.label).toBe("AI assistants");
    expect(sectionForPath(SETTINGS_SECTIONS, "ai-assistants/unknown")).toBeUndefined();
    expect(sectionForPath(SETTINGS_SECTIONS, "account/unknown")).toBeUndefined();
    expect(sectionForPath(SETTINGS_SECTIONS, "notifications/new")?.label).toBe("Notifications");
  });

  it("labels settings pages from sections and pages", () => {
    expect(settingsPageLabel("branding")).toBe("Branding");
    expect(settingsPageLabel("allowlist")).toBe("Allowlist");
    expect(settingsPageLabel("notifications")).toBe("Notifications");
    expect(settingsPageLabel("ai-assistants")).toBe("AI assistants");
    expect(settingsPageLabel("account")).toBe("Account");
    expect(settingsPageLabel("")).toBeUndefined();
    expect(settingsPageLabel("nope")).toBeUndefined();
    expect(labelForSegment([{ segment: "a", label: "A" }], "b")).toBeUndefined();
  });
});
