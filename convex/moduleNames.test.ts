/// <reference types="vite/client" />
import { expect, test } from "vite-plus/test";

const modules = Object.keys(
  import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts", "!/convex/_generated/**"]),
);

test("every Convex module path is one Convex can deploy", () => {
  const undeployable = modules.filter((path) =>
    path
      .replace(/^\/convex\//, "")
      .split("/")
      .some((segment) => !/^[\w.]+$/.test(segment)),
  );

  expect(modules.length).toBeGreaterThan(0);
  expect(undeployable).toEqual([]);
});
