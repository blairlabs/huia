import { describe, expect, it } from "vite-plus/test";
import {
  auditActionCaption,
  auditEntryEventName,
  auditViaLabel,
} from "@/features/audit-log/audit-log-display";

function target(label: string) {
  return { id: "record-1", label, changes: [] };
}

describe("audit action caption", () => {
  it("appends the event name for a child record inside an event", () => {
    const entry = { targets: [target("Sam Lee")], eventName: "Wrenfield Tech Night" };

    expect(auditActionCaption(entry)).toBe("Sam Lee · Wrenfield Tech Night");
    expect(auditEntryEventName(entry)).toBe("Wrenfield Tech Night");
  });

  it("omits the event name when it duplicates the record label", () => {
    const entry = { targets: [target("Wrenfield Tech Night")], eventName: "Wrenfield Tech Night" };

    expect(auditActionCaption(entry)).toBe("Wrenfield Tech Night");
    expect(auditEntryEventName(entry)).toBeUndefined();
  });

  it("includes the event name on multi-record and bulk actions", () => {
    expect(
      auditActionCaption({
        targets: [target("Sam Lee"), target("Alex Kim")],
        eventName: "Wrenfield Tech Night",
      }),
    ).toBe("2 records · Wrenfield Tech Night");

    expect(
      auditActionCaption({
        paginatedTargets: true,
        targets: [],
        eventName: "Wrenfield Tech Night",
      }),
    ).toBe("Bulk action · Wrenfield Tech Night");
  });

  it("handles organisation-wide entries and targetless event entries", () => {
    expect(auditActionCaption({ targets: [target("Wrenfield Commons")] })).toBe(
      "Wrenfield Commons",
    );
    expect(auditActionCaption({ targets: [], eventName: "Wrenfield Tech Night" })).toBe(
      "Wrenfield Tech Night",
    );
    expect(auditActionCaption({ targets: [] })).toBeUndefined();
  });
});

describe("audit via label", () => {
  it("names the AI assistant a change was made through", () => {
    expect(auditViaLabel({ kind: "mcp", clientName: "Claude" })).toBe("Via Claude");
  });
});
