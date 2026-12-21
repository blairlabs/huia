import path from "node:path";
import { Data, Effect, FileSystem } from "effect";
import type { PlatformError } from "effect";
import { failWithErrno } from "./errno.ts";

/** Each Convex component in this repository and the generated file that lists its modules. */
const COMPONENTS = [
  { directory: "convex", generatedApi: "convex/_generated/api.d.ts" },
  { directory: "convex/betterAuth", generatedApi: "convex/betterAuth/_generated/api.ts" },
] as const;

const MODULE_EXTENSION = /\.(?:[cm]?[jt]s|[jt]sx)$/u;
const TYPESCRIPT_EXTENSION = /\.tsx?$/u;
const IMPORT_OR_EXPORT = /^\s{0,100}(?:import|export)/mu;
const GENERATED_IMPORT = /^import type \* as \w+ from "\.\.\/(.+)\.js";$/gmu;

/** Failure returned when a generated `api` file does not list exactly the Convex modules on disk. */
export class ConvexModulesOutOfDateError extends Data.TaggedError("ConvexModulesOutOfDateError")<{
  readonly operation: "checkConvexGeneratedModules";
  readonly reason: "ModulesDiffer";
  readonly missing: ReadonlyArray<string>;
  readonly extra: ReadonlyArray<string>;
  readonly message: string;
}> {}

/** Failure returned when a Convex module, directory or generated `api` file cannot be read. */
export class ConvexModulesReadError extends Data.TaggedError("ConvexModulesReadError")<{
  readonly operation: "checkConvexGeneratedModules";
  readonly reason: "ReadFailed";
  readonly path: string;
  readonly errorCode: string | undefined;
  readonly message: string;
  readonly cause: unknown;
}> {}

function orReadError(root: string, file: string) {
  return <A>(
    read: Effect.Effect<A, PlatformError.PlatformError>,
  ): Effect.Effect<A, ConvexModulesReadError> =>
    read.pipe(
      Effect.catchTag(
        "PlatformError",
        failWithErrno(
          ({ errorCode, cause }) =>
            new ConvexModulesReadError({
              operation: "checkConvexGeneratedModules",
              reason: "ReadFailed",
              path: file,
              errorCode,
              message: `Convex modules could not be compared with the generated code because ${path.relative(root, file)} could not be read (${errorCode ?? "unknown error"}). Restore it or fix its permissions, then retry.`,
              cause,
            }),
        ),
      ),
    );
}

const listFiles = (
  root: string,
  directory: string,
): Effect.Effect<ReadonlyArray<string>, ConvexModulesReadError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const entries = yield* fs.readDirectoryEntries(directory).pipe(orReadError(root, directory));
    const files: string[] = [];

    for (const { name, type } of entries) {
      const child = path.join(directory, name);

      if (type === "File") files.push(child);

      if (type === "Directory") {
        const nested = yield* listFiles(root, child);

        if (!nested.includes(path.join(child, "convex.config.ts"))) files.push(...nested);
      }
    }

    return files;
  });

/**
 * List the modules Convex generates code for in one component, as `/`-separated paths from `root` without extensions.
 * The rules are Convex's own: `entryPoints` in `node_modules/convex/src/bundler/index.ts` picks the files, and `importPath` in `node_modules/convex/src/cli/codegen_templates/api.ts` names them.
 */
const listConvexModules = Effect.fn("listConvexModules")(function* (
  root: string,
  component: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const directory = path.join(root, component);
  const modules: string[] = [];

  for (const file of yield* listFiles(root, directory)) {
    const relative = path.relative(directory, file);
    const { base, name, dir } = path.parse(relative);

    const skipped =
      !MODULE_EXTENSION.test(base) ||
      relative.startsWith(`_generated${path.sep}`) ||
      /^[.#]/u.test(base) ||
      base === "schema.ts" ||
      base === "schema.js" ||
      name.includes(".") ||
      relative.includes(" ");

    if (skipped) continue;

    if (TYPESCRIPT_EXTENSION.test(base)) {
      const source = yield* fs.readFileString(file).pipe(orReadError(root, file));

      if (!IMPORT_OR_EXPORT.test(source)) continue;
    }

    modules.push(path.join(component, dir, name).replaceAll(path.sep, "/"));
  }

  return modules;
});

/**
 * Check, without starting Convex, that the committed `api` files list exactly the Convex modules under `root`.
 *
 * @returns Nothing when they match, `ConvexModulesOutOfDateError` naming the modules that differ, or `ConvexModulesReadError` when a file or directory cannot be read.
 */
export const checkConvexGeneratedModules = Effect.fn("checkConvexGeneratedModules")(function* (
  root: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const onDisk = new Set<string>();
  const listed = new Set<string>();

  for (const { directory, generatedApi } of COMPONENTS) {
    for (const module of yield* listConvexModules(root, directory)) onDisk.add(module);
    const file = path.join(root, generatedApi);
    const generated = yield* fs.readFileString(file).pipe(orReadError(root, file));

    for (const [, module] of generated.matchAll(GENERATED_IMPORT))
      listed.add(`${directory}/${module}`);
  }

  const missing = [...onDisk].filter((module) => !listed.has(module)).toSorted();
  const extra = [...listed].filter((module) => !onDisk.has(module)).toSorted();

  if (missing.length === 0 && extra.length === 0) return;

  const differences = [
    ...(missing.length > 0 ? [`missing ${missing.join(", ")}`] : []),
    ...(extra.length > 0 ? [`still lists ${extra.join(", ")}`] : []),
  ];

  return yield* new ConvexModulesOutOfDateError({
    operation: "checkConvexGeneratedModules",
    reason: "ModulesDiffer",
    missing,
    extra,
    message: `Convex generated code is out of date: ${differences.join("; ")}. Run \`pnpm exec convex codegen\` and commit the result.`,
  });
});
