import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { Effect } from "effect";
import { afterEach, expect, test } from "vite-plus/test";
import {
  checkConvexGeneratedModules,
  ConvexModulesOutOfDateError,
  ConvexModulesReadError,
} from "./convexGeneratedModules.ts";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const MODULE = "export const value = 1;\n";

function generatedApi(modules: ReadonlyArray<string>): string {
  return modules
    .map((module) => `import type * as ${module.replaceAll("/", "_")} from "../${module}.js";\n`)
    .join("");
}

/** A repository whose generated code is up to date, with `changes` written over it. */
function createRepo(changes: Record<string, string> = {}): string {
  const root = mkdtempSync(path.join(tmpdir(), "convex-generated-modules-"));
  roots.push(root);

  const files = {
    "convex/_generated/api.d.ts": generatedApi(["events", "lib/slug"]),
    "convex/events.ts": MODULE,
    "convex/lib/slug.ts": MODULE,
    "convex/betterAuth/_generated/api.ts": generatedApi(["adapter"]),
    "convex/betterAuth/convex.config.ts": MODULE,
    "convex/betterAuth/adapter.ts": MODULE,
    ...changes,
  };

  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }

  return root;
}

function check(root: string) {
  return Effect.runPromise(
    checkConvexGeneratedModules(root).pipe(Effect.provide(NodeServices.layer)),
  );
}

function failureOf(root: string) {
  return Effect.runPromise(
    Effect.flip(checkConvexGeneratedModules(root)).pipe(Effect.provide(NodeServices.layer)),
  );
}

test("files Convex does not treat as modules are not expected in the generated code", async () => {
  const root = createRepo({
    "convex/schema.ts": MODULE,
    "convex/auth.config.ts": MODULE,
    "convex/events.test.ts": MODULE,
    "convex/tsconfig.json": "{}",
    "convex/lib/schema.ts": MODULE,
    "convex/lib/.draft.ts": MODULE,
    "convex/lib/#slug.ts": MODULE,
    "convex/lib/slug copy.ts": MODULE,
    "convex/lib/empty.ts": "// nothing here yet\n",
  });

  await expect(check(root)).resolves.toBeUndefined();
});

test("a renamed module is reported as missing under its new name and extra under its old one", async () => {
  const root = createRepo({ "convex/lib/slugs.tsx": MODULE });
  rmSync(path.join(root, "convex/lib/slug.ts"));

  const failure = await failureOf(root);

  expect(failure).toBeInstanceOf(ConvexModulesOutOfDateError);
  expect(failure).toMatchObject({
    missing: ["convex/lib/slugs"],
    extra: ["convex/lib/slug"],
    message:
      "Convex generated code is out of date: missing convex/lib/slugs; still lists convex/lib/slug. Run `pnpm exec convex codegen` and commit the result.",
  });
});

test("a component's module listed only in the root generated code is out of date in both", async () => {
  const root = createRepo({
    "convex/_generated/api.d.ts": generatedApi(["events", "lib/slug", "betterAuth/oauthGrants"]),
    "convex/betterAuth/oauthGrants.ts": MODULE,
  });

  expect(await failureOf(root)).toMatchObject({
    missing: ["convex/betterAuth/oauthGrants"],
    extra: ["convex/betterAuth/oauthGrants"],
  });
});

test("a generated file that cannot be read is named", async () => {
  const root = createRepo();
  const file = path.join(root, "convex/_generated/api.d.ts");
  rmSync(file);

  const failure = await failureOf(root);

  expect(failure).toBeInstanceOf(ConvexModulesReadError);
  expect(failure).toMatchObject({ path: file, errorCode: "ENOENT" });
});
