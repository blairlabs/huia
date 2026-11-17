import { describe, expect, it } from "vite-plus/test";
import { exclusiveTaskReducer, initialExclusiveTaskState } from "@/hooks/use-exclusive-task";

type Task = { kind: "uploading"; name: string } | { kind: "removing" };

describe("exclusive task machine", () => {
  it("starts idle", () => {
    expect(initialExclusiveTaskState<Task>()).toEqual({ kind: "idle" });
  });

  it("runs one task at a time and keeps its payload", () => {
    const uploading = exclusiveTaskReducer<Task>(initialExclusiveTaskState(), {
      type: "task-started",
      task: { kind: "uploading", name: "logo.png" },
    });

    expect(uploading).toEqual({ kind: "uploading", name: "logo.png" });
    expect(
      exclusiveTaskReducer(uploading, { type: "task-started", task: { kind: "removing" } }),
    ).toBe(uploading);
  });

  it("returns to idle when the task settles", () => {
    expect(exclusiveTaskReducer<Task>({ kind: "removing" }, { type: "task-settled" })).toEqual({
      kind: "idle",
    });
  });
});
