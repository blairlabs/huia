import { describe, expect, it } from "vite-plus/test";
import {
  initialCommitOnBlurState,
  initialDebouncedSaveState,
  transitionCommitOnBlur,
  transitionDebouncedSave,
} from "@/components/settings/auto-save-field-state";
import type {
  CommitOnBlurEvent,
  CommitOnBlurState,
} from "@/components/settings/auto-save-field-state";

const rules = {
  equals: (a: string, b: string) => a === b,
  validate: (value: string) => (value.length > 5 ? "Too long" : undefined),
};

function commitOnBlur(state: CommitOnBlurState<string>, event: CommitOnBlurEvent<string>) {
  return transitionCommitOnBlur(state, event, rules);
}

describe("commit-on-blur field", () => {
  it("saves a changed, valid draft once", () => {
    const editing = commitOnBlur(initialCommitOnBlurState("a"), {
      type: "draft-changed",
      value: "b",
    }).state;

    const committed = commitOnBlur(editing, { type: "commit-requested", draft: "b", value: "b" });

    expect(committed.state).toMatchObject({
      draft: "b",
      editing: false,
      submitted: { value: "b" },
    });
    expect(committed.effects).toEqual([{ type: "save", value: "b" }]);
    expect(
      commitOnBlur(committed.state, { type: "commit-requested", draft: "b", value: "b" }).effects,
    ).toEqual([]);
  });

  it("does not save a draft that matches the server value", () => {
    const committed = commitOnBlur(initialCommitOnBlurState("a"), {
      type: "commit-requested",
      draft: "a",
      value: "a",
    });

    expect(committed.effects).toEqual([]);
    expect(committed.state.error).toBeUndefined();
  });

  it("keeps an invalid draft and shows the error without saving", () => {
    const committed = commitOnBlur(initialCommitOnBlurState("a"), {
      type: "commit-requested",
      draft: "toolong",
      value: "toolong",
    });

    expect(committed.effects).toEqual([]);
    expect(committed.state).toMatchObject({ draft: "toolong", editing: false, error: "Too long" });
  });

  it("allows a retry after a failed save", () => {
    const committed = commitOnBlur(initialCommitOnBlurState("a"), {
      type: "commit-requested",
      draft: "b",
      value: "b",
    }).state;

    const failed = commitOnBlur(committed, {
      type: "save-settled",
      result: { ok: false, message: "Offline" },
    }).state;

    expect(failed).toMatchObject({ error: "Offline", submitted: null });
    expect(
      commitOnBlur(failed, { type: "commit-requested", draft: "b", value: "b" }).effects,
    ).toEqual([{ type: "save", value: "b" }]);
  });

  it("follows the server value unless the field is being edited", () => {
    const idle = commitOnBlur(initialCommitOnBlurState("a"), {
      type: "server-value-changed",
      value: "z",
    }).state;

    expect(idle).toMatchObject({ draft: "z", synced: "z" });

    const editing = commitOnBlur(initialCommitOnBlurState("a"), {
      type: "draft-changed",
      value: "b",
    }).state;

    expect(commitOnBlur(editing, { type: "server-value-changed", value: "z" }).state).toMatchObject(
      { draft: "b", synced: "z" },
    );
  });

  it("reverts to the server value", () => {
    const editing = commitOnBlur(initialCommitOnBlurState("a"), {
      type: "draft-changed",
      value: "b",
    }).state;

    expect(commitOnBlur(editing, { type: "reverted" }).state).toMatchObject({
      draft: "a",
      editing: false,
      error: undefined,
    });
  });
});

describe("debounced save field", () => {
  it("schedules a versioned save for each valid change", () => {
    const first = transitionDebouncedSave(
      initialDebouncedSaveState("a"),
      { type: "draft-changed", value: "b" },
      rules,
    );

    expect(first.state).toMatchObject({ draft: "b", dirty: true, version: 1 });
    expect(first.effects).toEqual([{ type: "save", value: "b", version: 1 }]);
  });

  it("does not schedule a save for an invalid change", () => {
    const invalid = transitionDebouncedSave(
      initialDebouncedSaveState("a"),
      { type: "draft-changed", value: "toolong" },
      rules,
    );

    expect(invalid.state.error).toBe("Too long");
    expect(invalid.effects).toEqual([]);
  });

  it("clears dirty only when the latest save succeeds", () => {
    const first = transitionDebouncedSave(
      initialDebouncedSaveState("a"),
      { type: "draft-changed", value: "b" },
      rules,
    ).state;

    const second = transitionDebouncedSave(
      first,
      { type: "draft-changed", value: "c" },
      rules,
    ).state;

    const stale = transitionDebouncedSave(
      second,
      { type: "save-settled", version: 1, result: { ok: true } },
      rules,
    ).state;

    expect(stale.dirty).toBe(true);
    expect(
      transitionDebouncedSave(
        stale,
        { type: "save-settled", version: 2, result: { ok: true } },
        rules,
      ).state.dirty,
    ).toBe(false);
  });

  it("keeps a dirty draft when the server value changes", () => {
    const dirty = transitionDebouncedSave(
      initialDebouncedSaveState("a"),
      { type: "draft-changed", value: "b" },
      rules,
    ).state;

    expect(
      transitionDebouncedSave(dirty, { type: "server-value-changed", value: "z" }, rules).state,
    ).toMatchObject({ draft: "b", synced: "z" });
  });
});
