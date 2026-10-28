// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Each fixture marks the lines its rule must report with a trailing `// bad`.
// All fixtures are linted in one oxlint run; a test then compares the reported
// lines of one fixture with its markers.

const repoRoot = path.resolve(import.meta.dirname, "../..");
const pluginPath = path.join(repoRoot, "tools/oxlint/lectern.mjs");
const oxlintBin = path.join(repoRoot, "node_modules/.bin/oxlint");

const RULES = [
  "shared-module-purity",
  "render-pure",
  "link-not-button",
  "single-email-path",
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
    writeFileSync(path.join(workDir, file), source);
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
