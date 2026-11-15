import { describe, expect, it } from "vite-plus/test";
import { formSyncState, hasUnsavedChanges, shouldResetForm } from "@/hooks/use-synced-form";

describe("formSyncState", () => {
  it("is pristine when the form still holds its default values", () => {
    expect(formSyncState(true, false)).toBe("pristine");
  });

  it("is dirty once the form holds edited values", () => {
    expect(formSyncState(false, false)).toBe("dirty");
  });

  it("is entity-changed when the saved entity moved on, even with edits", () => {
    expect(formSyncState(false, true)).toBe("entity-changed");
    expect(formSyncState(true, true)).toBe("entity-changed");
  });
});

describe("shouldResetForm", () => {
  it("resets pristine and entity-changed forms but keeps dirty edits", () => {
    expect(shouldResetForm("pristine")).toBe(true);
    expect(shouldResetForm("entity-changed")).toBe(true);
    expect(shouldResetForm("dirty")).toBe(false);
  });
});

describe("hasUnsavedChanges", () => {
  it("reports edits only", () => {
    expect(hasUnsavedChanges({ isDefaultValue: true })).toBe(false);
    expect(hasUnsavedChanges({ isDefaultValue: false })).toBe(true);
  });
});
