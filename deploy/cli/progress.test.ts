import path from "node:path";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import {
  emptyDirectory,
  fileMode,
  readFile,
  runFiles,
  tempDirectory,
  writeFile,
} from "./files-test-helper.ts";

const root = await tempDirectory("huia-progress-");

vi.stubEnv("HUIA_ROOT", root);

const { isFinished, markFinished } = await import("./progress.ts");

const file = path.join(root, "progress");

beforeEach(async () => {
  await emptyDirectory(root);
});

test("no step is finished before the progress file exists", async () => {
  expect(await runFiles(isFinished("site"))).toBe(false);
});

test("a finished step is recorded once, after the steps before it, in a private file", async () => {
  await runFiles(markFinished("site"));
  await runFiles(markFinished("convex"));
  await runFiles(markFinished("site"));

  expect(await runFiles(isFinished("convex"))).toBe(true);
  expect(await readFile(file)).toBe("site\nconvex\n");
  expect(await fileMode(file)).toBe(0o600);
});

test("blank lines and spaces in the progress file are ignored", async () => {
  await writeFile(file, " site \n\nconvex");

  expect(await runFiles(isFinished("site"))).toBe(true);
  expect(await runFiles(isFinished(""))).toBe(false);
});
