// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Each fixture marks the lines its rule must report with a trailing `// bad`.
// All fixtures are linted in one oxlint run; a test then compares the reported
// lines of one fixture with its markers. The marker is stripped before linting,
// so a rule that reads comment text sees only the fixture.

const repoRoot = path.resolve(import.meta.dirname, "../..");
const pluginPath = path.join(repoRoot, "tools/oxlint/lectern.mjs");
const oxlintBin = path.join(repoRoot, "node_modules/.bin/oxlint");

const RULES = [
  "shared-module-purity",
  "render-pure",
  "link-not-button",
  "single-email-path",
  "require-suppression-reason",
  "no-low-value-comments",
] as const;

const FIXTURES: Record<string, { rule: (typeof RULES)[number]; source: string }> = {
  "convex/lib/limits.ts": {
    rule: "shared-module-purity",
    source: `
import { query } from "../_generated/server"; // bad
import { api } from "../_generated/api"; // bad
import { cronJobs } from "convex/server"; // bad
import { readFileSync } from "node:fs"; // bad
import { requireUser } from "./auth"; // bad
import { events } from "../events"; // bad
import { slugify } from "./slug"; // bad
import { slugify as slug2 } from "@/convex/lib/slug"; // bad
import { schema } from "@/convex/schema"; // bad
export { schema as reexportedSchema } from "@/convex/schema"; // bad
export * from "@/convex/schema"; // bad
const dynamicSchema = import("@/convex/schema"); // bad
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { Doc as SchemaDoc } from "@/convex/schema";
export type { Doc as ReexportedDoc } from "@/convex/schema";
const dynamicData = import("../_generated/dataModel");
import { LIST_LIMIT } from "./cappedList";
import { isValidHexColor } from "./color";
import { z } from "zod";
import { ConvexError } from "convex/values";
`,
  },
  "src/render.tsx": {
    rule: "render-pure",
    source: `
function Banner() {
  const agent = navigator.userAgent; // bad
  const wide = window.innerWidth > 100; // bad
  const stored = localStorage.getItem("k"); // bad
  const session = sessionStorage.getItem("k"); // bad
  const title = document.title; // bad
  return <p>{navigator.language}</p>; // bad
}
export default function useWidth() {
  return window.innerWidth; // bad
}
export default function () {
  return <p>{document.title}</p>; // bad
}
function Shadowed({ document }: { document: string }) {
  return <p>{document}</p>;
}
function GoodComponent() {
  const [width] = useState(() => window.innerWidth);
  const ssrSafe = typeof window !== "undefined";
  useEffect(() => {
    const agent = navigator.userAgent;
    localStorage.setItem("k", "v");
  }, []);
  const onClick = () => sessionStorage.getItem("k");
  const obj = { window: 1, document: 2 };
  const read = obj.window + obj.document;
  return <button onClick={onClick}>{width + read.length + ssrSafe.toString()}</button>;
}
function helper() {
  return window.innerWidth;
}
`,
  },
  "src/link.tsx": {
    rule: "link-not-button",
    source: `
const a = <Button render={<Link to="/" />}>Go</Button>; // bad
const b = <Button render={<a href="/x" />}>Go</Button>; // bad
const c = <Button render={<span />}>Go</Button>;
const d = <Link to="/" className={cn(buttonVariants({}))}>Go</Link>;
const e = <BreadcrumbLink render={<Link to="/" />}>Go</BreadcrumbLink>;
`,
  },
  "convex/email.ts": {
    rule: "single-email-path",
    source: `
await resend.sendEmail(ctx, { to: "a@example.com" }); // bad
await resend.sendEmailManually(ctx, {}); // bad
const client = resend;
await client.sendEmail(ctx, args); // bad
await ctx.resend.sendEmail(ctx, args); // bad
await sendEmail(ctx, args);
await resend.status(ctx, id);
await resend.cancelEmail(ctx, id);
`,
  },
  "src/suppressions.ts": {
    rule: "require-suppression-reason",
    source: `
// Positions are stable for a given string.
// oxlint-disable-next-line lectern/render-pure
const explained = "ok";
// The fixture is invalid on purpose.
/* @ts-expect-error */
// oxlint-disable-next-line lectern/render-pure
const stacked: number = "text";
// @ts-expect-error -- the fixture is deliberately invalid
/* oxlint-disable-next-line lectern/render-pure */
const sharedReason: number = "text";
// oxlint-disable-next-line lectern/render-pure // bad
const unexplained = "bad";
/* oxlint-disable lectern/render-pure */ // bad
const fileWide = "bad";
/* oxlint-enable lectern/render-pure */
const enabled = "ok";
/* @ts-expect-error */ // bad
const tsBlock: number = "text";
// @ts-ignore // bad
const tsLine: number = "text";
// The fixture passes a string on purpose.
// @ts-nocheck
const tsExplained: number = "text";
//
/* */
// oxlint-disable-next-line lectern/render-pure // bad
const blankAbove = "bad";
// A reason the blank line separates from the directive.

/* oxlint-disable-next-line lectern/render-pure */ // bad
const separated = "bad";
const first = 1; // the first value
const second = 2; // oxlint-disable-line lectern/render-pure // bad
`,
  },
  "src/low-value-comments.ts": {
    rule: "no-low-value-comments",
    source: `
// @license MIT
// TODO(#123): replace the placeholder fixtures when the real ones land.

// ---------------- helpers ---------------- // bad
const one = 1;
// Arrange // bad
one.toFixed();
// const total = one + 1; // bad
const total = 2;
// const alpha = total + 1; // bad
// const beta = alpha + 1;
const gamma = 2;
// The total count value // bad
const totalCount = total + gamma;
// The retry loop backs off because the emulator rejects bursts. // bad
// A request that fails twice is retried with a doubled delay.
// Anything after the third failure surfaces to the caller.
// The ceiling keeps a broken emulator from hanging the suite.
// Keep this in step with the retry policy in lib/backoff.ts.
const retryLimit = 3;
// @param {number} count
// @returns {string}
function describe(count: number) {
  return String(count);
}
/* eslint-disable-next-line typescript/no-unsafe-type-assertion -- the fixture needs a cast */
const cast = one as unknown as string;
// regression: #123 the count is stable across restarts
const regressionCheck = total + cast.length + describe(retryLimit).length;
// The handler reads the cached value once, then writes it back to the
// store. A second read would race the write, so the value is captured
// before the await. The cache is per-request and never shared.
// Keep this comment short enough to pass the limit check.
const cached = regressionCheck;
// Doubles the value.
const doubled = cached * 2;
`,
  },
};

type Diagnostic = { code: string; filename: string; labels: { span: { line: number } }[] };

function isDiagnostic(value: unknown): value is Diagnostic {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    typeof value.code === "string" &&
    "filename" in value &&
    typeof value.filename === "string" &&
    "labels" in value &&
    Array.isArray(value.labels)
  );
}

function stdoutOf(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "stdout" in error &&
    typeof error.stdout === "string"
  ) {
    return error.stdout;
  }

  return "";
}

function parseDiagnostics(output: string): Diagnostic[] {
  const parsed: unknown = JSON.parse(output);

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("diagnostics" in parsed) ||
    !Array.isArray(parsed.diagnostics)
  ) {
    return [];
  }

  return parsed.diagnostics.filter(isDiagnostic);
}

let workDir: string;
let diagnostics: Diagnostic[];

beforeAll(() => {
  workDir = mkdtempSync(path.join(tmpdir(), "lectern-oxlint-"));

  for (const [file, { source }] of Object.entries(FIXTURES)) {
    mkdirSync(path.dirname(path.join(workDir, file)), { recursive: true });
    writeFileSync(path.join(workDir, file), source.replaceAll(/ *\/\/ bad$/gmu, ""));
  }

  writeFileSync(
    path.join(workDir, ".oxlintrc.json"),
    JSON.stringify({
      plugins: [],
      categories: { correctness: "off" },
      env: { browser: true, es2024: true, node: true },
      jsPlugins: [pluginPath],
      rules: Object.fromEntries(RULES.map((rule) => [`lectern/${rule}`, "error"])),
    }),
  );

  let output: string;

  try {
    output = execFileSync(oxlintBin, ["--format=json", "."], { cwd: workDir, encoding: "utf8" });
  } catch (error) {
    // oxlint exits 1 when it reports errors; the report is still on stdout.
    output = stdoutOf(error);
  }

  diagnostics = parseDiagnostics(output);
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

function reportedLines(file: string, rule: string): number[] {
  return diagnostics
    .filter((d) => d.filename === file && d.code === `lectern(${rule})`)
    .map((d) => d.labels[0].span.line)
    .toSorted((a, b) => a - b);
}

function markedLines(file: string): number[] {
  return FIXTURES[file].source
    .split("\n")
    .flatMap((line, index) => (line.endsWith("// bad") ? [index + 1] : []));
}

describe("lectern oxlint rules", () => {
  for (const [file, { rule }] of Object.entries(FIXTURES)) {
    it(`${rule} reports exactly the marked lines of ${file}`, () => {
      const expected = markedLines(file);
      expect(reportedLines(file, rule)).toEqual(expected);
    });
  }

  it("every rule has at least one positive fixture", () => {
    const rulesWithPositives = RULES.filter((rule) =>
      Object.entries(FIXTURES).some(
        ([file, fixture]) => fixture.rule === rule && markedLines(file).length > 0,
      ),
    );

    expect(rulesWithPositives).toEqual([...RULES]);
  });

  it("reports nothing outside the fixtures it is meant for", () => {
    const unexpected = diagnostics.filter(
      (d) => !d.code.startsWith("lectern(") || FIXTURES[d.filename]?.rule !== d.code.slice(8, -1),
    );

    expect(unexpected).toEqual([]);
  });
});
