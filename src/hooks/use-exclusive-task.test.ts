import { act } from "react";
import { expect, test, vi } from "vite-plus/test";
import { useExclusiveTask } from "@/hooks/use-exclusive-task";
import { renderHook } from "@/lib/render-hook-test-helper";

type Task = { kind: "uploading"; name: string } | { kind: "removing" };

test("runs one task at a time, drops overlapping runs, and returns to idle when it settles", async () => {
  const hook = renderHook(() => useExclusiveTask<Task>());
  const first = Promise.withResolvers<void>();
  const secondWork = vi.fn<() => Promise<void>>(() => Promise.resolve());

  expect(hook.current().state).toEqual({ kind: "idle" });

  let firstRun: Promise<void> | undefined;

  await act(async () => {
    firstRun = hook.current().run({ kind: "uploading", name: "logo.png" }, () => first.promise);
    await hook.current().run({ kind: "removing" }, secondWork);
  });

  expect(hook.current().state).toEqual({ kind: "uploading", name: "logo.png" });
  expect(secondWork).not.toHaveBeenCalled();

  await act(async () => {
    first.resolve();
    await firstRun;
  });

  expect(hook.current().state).toEqual({ kind: "idle" });
  hook.unmount();
});

test("returns to idle and releases the lock if a task rejects", async () => {
  const hook = renderHook(() => useExclusiveTask<Task>());

  await act(async () => {
    await expect(
      hook.current().run({ kind: "removing" }, () => Promise.reject(new Error("failed"))),
    ).rejects.toThrow("failed");
  });

  expect(hook.current().state).toEqual({ kind: "idle" });

  const afterFailure = vi.fn<() => Promise<void>>(() => Promise.resolve());

  await act(async () => {
    await hook.current().run({ kind: "removing" }, afterFailure);
  });

  expect(afterFailure).toHaveBeenCalledOnce();
  hook.unmount();
});
