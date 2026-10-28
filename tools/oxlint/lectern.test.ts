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
  "convex-typed-patch",
  "shared-module-purity",
  "format-via-lib",
  "link-not-button",
  "single-email-path",
  "render-pure",
] as const;

const FIXTURES: Record<string, { rule: (typeof RULES)[number]; source: string }> = {
  "convex/typed-patch.ts": {
    rule: "convex-typed-patch",
    source: `
const loose: Record<string, unknown> = {}; // bad
const looseNested: Array<Record<string, unknown>> = []; // bad
const counts: Record<string, number> = {};
const typed: Partial<Doc<"events">> = {};
`,
  },
  "src/purity-from-src.tsx": {
    rule: "shared-module-purity",
    source: `
import { requireUser } from "@/convex/lib/auth"; // bad
import { toPublicOrg } from "@/convex/organizations"; // bad
import { schemaValue } from "../../convex/schema"; // bad
import { helper } from "../convex/lib/slug"; // bad
import { LIST_LIMIT } from "@/convex/lib/limits";
import { eventStatusLabel } from "@/convex/lib/eventStatus";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import type { RichTextContent } from "@/convex/schema";
import { type Other, fromAuth } from "@/convex/lib/auth"; // bad
import { type A, type B } from "@/convex/lib/auth";
import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { v } from "convex/values";
`,
  },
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
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { LIST_LIMIT } from "./cappedList";
import { isValidHexColor } from "./color";
import { z } from "zod";
import { ConvexError } from "convex/values";
`,
  },
  "convex/lib/auth.ts": {
    rule: "shared-module-purity",
    source: `
import { query } from "../_generated/server";
import { cronJobs } from "convex/server";
`,
  },
  "src/format.tsx": {
    rule: "format-via-lib",
    source: `
const a = new Intl.DateTimeFormat("en-NZ"); // bad
const b = new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD" }); // bad
const c = Intl.DateTimeFormat("en-NZ"); // bad
const d = (1234.5).toLocaleString(); // bad
const e = new Date().toLocaleDateString("en-NZ"); // bad
const f = new Date().toLocaleTimeString(); // bad
const g = new Date().toISOString();
const h = formatDateTime(Date.now());
const i = new Date();
`,
  },
  "src/link.tsx": {
    rule: "link-not-button",
    source: `
const a = <Button render={<Link to="/" />}>Go</Button>; // bad
const b = <Button render={<a href="/x" />}>Go</Button>; // bad
const c = <Button href="/x">Go</Button>; // bad
const d = <Button to="/x">Go</Button>; // bad
const e = <Slot asChild>Go</Slot>; // bad
const f = <Button asChild>Go</Button>; // bad
const g = <Link to="/" className={cn(buttonVariants({}))}>Go</Link>;
const h = <Button onClick={go}>Go</Button>;
const i = <Button render={<span />}>Go</Button>;
const j = <BreadcrumbLink render={<Link to="/" />}>Go</BreadcrumbLink>;
const k = <Tooltip render={<a href="/x" />} />;
`,
  },
  "convex/email.ts": {
    rule: "single-email-path",
    source: `
await resend.sendEmail(ctx, { to: "a@example.com" }); // bad
const id = await resend.sendEmail(ctx, args); // bad
await sendEmail(ctx, args);
await resend.status(ctx, id);
await resend.cancelEmail(ctx, id);
await mailer.sendEmail(ctx, args);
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
  const stamp = Date.now(); // bad
  const roll = Math.random(); // bad
  return <p>{navigator.language}</p>; // bad
}
const Arrow = () => {
  return <p>{Date.now()}</p>; // bad
};
export default function useWidth() {
  return window.innerWidth; // bad
}
function GoodComponent() {
  const [width] = useState(() => window.innerWidth);
  const ssrSafe = typeof window !== "undefined";
  useEffect(() => {
    const agent = navigator.userAgent;
    const stamp = Date.now();
  }, []);
  const onClick = () => localStorage.setItem("k", String(Math.random()));
  const obj = { window: 1, document: 2 };
  const read = obj.window + obj.document;
  return <button onClick={onClick}>{width}</button>;
}
function helper() {
  return window.innerWidth + Date.now();
}
`,
  },
};

type Diagnostic = { code: string; filename: string; labels: { span: { line: number } }[] };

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
      jsPlugins: [pluginPath],
      rules: Object.fromEntries(RULES.map((rule) => [`lectern/${rule}`, "error"])),
    }),
  );

  let output: string;
  try {
    output = execFileSync(oxlintBin, ["--format=json", "."], { cwd: workDir, encoding: "utf8" });
  } catch (error) {
    // oxlint exits 1 when it reports errors; the report is still on stdout.
    output = (error as { stdout: string }).stdout;
  }
  diagnostics = (JSON.parse(output) as { diagnostics: Diagnostic[] }).diagnostics;
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

function reportedLines(file: string, rule: string): number[] {
  return diagnostics
    .filter((d) => d.filename === file && d.code === `lectern(${rule})`)
    .map((d) => d.labels[0].span.line)
    .sort((a, b) => a - b);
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
