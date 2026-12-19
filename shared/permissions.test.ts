import { describe, expect, it } from "vite-plus/test";
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  accessHasPermission,
  hasPermission,
  membershipRoleLabel,
  permissionValidator,
} from "@/shared/permissions";
import type { Permission } from "@/shared/permissions";

describe("permissions", () => {
  it("grants admins every defined permission", () => {
    for (const permission of PERMISSIONS) {
      expect(hasPermission("admin", permission)).toBe(true);
    }
  });

  it("restricts helpers to check-in and event-day capabilities", () => {
    const expectedHelperPermissions: readonly Permission[] = [
      "org:read",
      "events:read",
      "check-in:read",
      "check-in:perform",
      "check-in:undo",
      "badges:reprint",
    ];

    expect(ROLE_PERMISSIONS.helper).toEqual(expectedHelperPermissions);

    for (const permission of PERMISSIONS) {
      expect(hasPermission("helper", permission)).toBe(
        expectedHelperPermissions.includes(permission),
      );
    }
  });

  it("validates exactly the defined permissions", () => {
    expect(permissionValidator.members.map((member) => member.value)).toEqual([...PERMISSIONS]);
  });

  it("evaluates CurrentAccess discriminated unions without boolean blindness", () => {
    expect(accessHasPermission(undefined, "org:read")).toBe(false);
    expect(accessHasPermission(null, "org:read")).toBe(false);
    expect(accessHasPermission({ kind: "none" }, "org:read")).toBe(false);
    expect(accessHasPermission({ kind: "member", role: "helper" }, "check-in:perform")).toBe(true);
    expect(accessHasPermission({ kind: "member", role: "helper" }, "events:read-drafts")).toBe(
      false,
    );
    expect(accessHasPermission({ kind: "member", role: "admin" }, "access:manage")).toBe(true);
  });

  it("formats role labels for UI copy", () => {
    expect(membershipRoleLabel("admin")).toBe("Admin");
    expect(membershipRoleLabel("helper")).toBe("Helper");
  });
});
