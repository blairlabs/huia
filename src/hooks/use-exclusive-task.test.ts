import { describe, expect, it } from "vite-plus/test";
import { exclusiveTaskReducer, initialExclusiveTaskState } from "@/hooks/use-exclusive-task";

type Task = "uploading" | "removing";

describe("exclusive task machine", () => {
  it("starts idle", () => {
    expect(initialExclusiveTaskState<Task>()).toEqual({ kind: "idle" });
  });

  it("runs one task at a time", () => {
    const uploading = exclusiveTaskReducer<Task>(initialExclusiveTaskState(), {
      type: "task-started",
      task: "uploading",
    });

    expect(uploading).toEqual({ kind: "uploading" });
    expect(exclusiveTaskReducer(uploading, { type: "task-started", task: "removing" })).toBe(
      uploading,
    );
  });

  it("returns to idle when the task settles", () => {
    expect(exclusiveTaskReducer<Task>({ kind: "removing" }, { type: "task-settled" })).toEqual({
      kind: "idle",
    });
  });
});
