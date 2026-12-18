// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const pluginPath = path.join(repoRoot, "tools/oxlint/huia.mjs");
const oxlintBin = path.join(repoRoot, "node_modules/.bin/oxlint");

const RULES = [
  "design-token-colors",
  "shared-module-purity",
  "render-pure",
  "single-email-path",
  "no-raw-convex-functions",
  "require-suppression-reason",
  "no-comments",
  "route-max-lines",
  "text-and-row-primitives",
  "no-number-coercion",
  "no-raw-controls",
  "no-bespoke-styles",
  "ui-library-feedback",
  "icon-alignment",
  "tagged-error-class",
] as const;

const longRouteSource = [
  ...Array.from({ length: 160 }, (_, index) => `const line${index + 1} = ${index + 1};`),
  "const line161 = 161; // bad",
].join("\n");

const boundaryRouteSource = Array.from(
  { length: 160 },
  (_, index) => `const line${index + 1} = ${index + 1};`,
).join("\n");

const tailwindTheme = readFileSync(
  path.join(repoRoot, "node_modules/tailwindcss/theme.css"),
  "utf8",
);

const paletteNames = [
  ...new Set([...tailwindTheme.matchAll(/--color-([a-z]+)-500:/g)].map((match) => match[1])),
];

const FIXTURES: Record<string, { rule: (typeof RULES)[number]; source: string }> = {
  "src/components/palette-examples.ts": {
    rule: "design-token-colors",
    source: paletteNames
      .map((name) => `const ${name} = "bg-${name}-500 var(--color-${name}-200)"; // bad`)
      .join("\n"),
  },
  "src/components/color-examples.tsx": {
    rule: "design-token-colors",
    source: `
const palette = "dark:hover:bg-neutral-950/50"; // bad
const variable = "var(--color-red-500)"; // bad
const arbitrary = "text-[#ffffff]"; // bad
const computed = \`bg-blue-500 \${active ? "text-primary" : "text-muted"}\`; // bad
const arbitraryNamed = "bg-[red] text-primary"; // bad
const arbitraryPurple = "text-[rebeccapurple]"; // bad
const arbitraryKeyword = "bg-[transparent] text-[currentColor] bg-[var(--hero)]";
const borderColor = { borderTopColor: "#ff0000" }; // bad
const outline = { outline: "1px solid red" }; // bad
const accent = { accentColor: "#f00" }; // bad
const namedBorder = { borderBlockEnd: "1px solid coral" }; // bad
const borderShorthand = { borderInlineStart: "1px solid #ff0000" }; // bad
const directional = "!border-t-red-500"; // bad
const uncommon = { color: "tomato" }; // bad
const anchor = <a href="#fff" className="block">Details</a>;
const good = "bg-black/32 text-white bg-hero text-primary-foreground";
const dynamic = { backgroundColor: selectedColor };
const hardcoded = { backgroundColor: "#ffffff" }; // bad
const named = { fill: "red" }; // bad
const functional = { color: "oklch(0.5 0.1 30)" }; // bad
const badSvg = <path fill="#fff" />; // bad
const goodSvg = <path fill="currentColor" />;
`,
  },
  "shared/limits.ts": {
    rule: "shared-module-purity",
    source: `
import { LIST_LIMIT } from "./limits-labels";
import { ConvexError } from "convex/values";
import { zid } from "convex-helpers/server/zod4";
import { z } from "zod";
import { readFileSync } from "node:fs"; // bad
import { cronJobs } from "convex/server"; // bad
import { api } from "@/convex/_generated/api"; // bad
import { requireUser } from "@/convex/lib/auth"; // bad
import { seedUsers } from "@/convex/dev/seedFixtures"; // bad
import { events } from "../convex/events"; // bad
import { slugify } from "@/lib/slug"; // bad
import { serverOnly } from "@/lib/server-only"; // bad
import { Resend } from "resend"; // bad
import Stripe from "stripe"; // bad
import { vEmailId } from "@convex-dev/resend"; // bad
import type { Doc } from "@/convex/_generated/dataModel";
import type { QueryCtx } from "@/convex/_generated/server";
import type { NotificationMessage } from "@/convex/notifications/notificationMessage";
import type { Id } from "../convex/_generated/dataModel";
import type { SeedPerson } from "../convex/dev/seedPeople";
import type { GenericQueryCtx } from "convex/server"; // bad
export { schema } from "@/convex/schema"; // bad
export * from "@/convex/schema"; // bad
const dynamicServer = import("node:fs"); // bad
`,
  },
  "shared/a/b.ts": {
    rule: "shared-module-purity",
    source: `
import { z } from "zod";
import { HEX_COLOR } from "../color";
import { readFileSync } from "node:fs"; // bad
import { api } from "@/convex/_generated/api"; // bad
`,
  },
  "src/raw-controls.tsx": {
    rule: "no-raw-controls",
    source: `
export function Toolbar({ Button, Card }: { Button: () => null; Card: () => null }) {
  return (
    <form>
      <button type="button">Save</button> // bad
      <input name="title" /> // bad
      <Card render={<details />} /> // bad
      <hr /> // bad
      <Button />
      <section role="group" />
      <a href="/">Home</a>
    </form>
  );
}
`,
  },
  "src/bespoke-styles.tsx": {
    rule: "no-bespoke-styles",
    source: `
export function Panel({ failed, cn }: { failed: boolean; cn: (...names: unknown[]) => string }) {
  return (
    <section>
      <div className="rounded-xl border bg-card p-4" /> // bad
      <div className="dark:bg-card/50" /> // bad
      <div className="size-8 animate-pulse rounded" /> // bad
      <a className="underline underline-offset-4" href="/" /> // bad
      <a className="hover:underline" href="/" /> // bad
      <a className="rounded-sm focus-visible:ring-2 focus-visible:ring-ring" href="/" /> // bad
      <a className="focus-visible:outline-2" href="/" /> // bad
      <span className={\`p-2 \${failed ? "animate-pulse" : ""}\`} /> // bad
      <span className={cn("text-xs", failed && "bg-card")} /> // bad
      <span className="bg-cardinal" />
      <span className="focus-visible:ring-offset-2 ring-1 no-underline text-muted-foreground" />
    </section>
  );
}
`,
  },
  "src/features/icon-alignment.tsx": {
    rule: "icon-alignment",
    source: `
import { CalendarIcon, MapPinIcon, PlusIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { IconText } from "@/components/icon-text";
import { Row } from "@/components/layout";
export function Details({ location, open }: { location?: string; open: boolean }) {
  const TrendIcon = open ? CalendarIcon : MapPinIcon;
  return (
    <section>
      <Row>
        <CalendarIcon /> // bad
        <span>Today</span>
      </Row>
      <p>
        {open ? <MapPinIcon /> : null} // bad
        {location}
      </p>
      <span>
        <MapPinIcon className="mt-0.5" /> // bad
      </span>
      <span>
        <MapPinIcon className="sm:-translate-y-px" /> // bad
      </span>
      <span>
        <Checkbox className="mt-0.5" /> // bad
      </span>
      <Button>
        <PlusIcon size={14} /> // bad
        Add
      </Button>
      <Button>
        <PlusIcon />
        Add
      </Button>
      <a className={buttonVariants({ variant: "ghost" })}>
        <PlusIcon />
        Add
      </a>
      <IconText icon={<CalendarIcon className="text-muted-foreground" />}>Today</IconText>
      <span className="flex size-6 items-center justify-center">
        <CalendarIcon className="size-3.5" />
      </span>
      <span>
        <Checkbox className="ms-2" />
      </span>
      <Label>
        <Checkbox /> // bad
        Send emails to imported participants
      </Label>
      <Label>
        <IconText icon={<Checkbox />}>Send emails</IconText>
      </Label>
      <IconText icon={<MapPinIcon />}>
        <Checkbox /> // bad
        Send emails
      </IconText>
      <span>
        <TrendIcon className="size-4" /> // bad
        <span>+4%</span>
      </span>
    </section>
  );
}
`,
  },
  "src/components/ui/icon-row.tsx": {
    rule: "icon-alignment",
    source: `
import { CalendarIcon } from "lucide-react";
import { Row } from "@/components/layout";
export function IconRow() {
  return (
    <Row>
      <CalendarIcon size={16} className="mt-0.5" />
      <span>Today</span>
    </Row>
  );
}
`,
  },
  "src/primitives.tsx": {
    rule: "text-and-row-primitives",
    source: `
export function Card({ tone }: { tone: string }) {
  return (
    <section>
      <h1 className="text-2xl font-semibold tracking-tight">Title</h1> // bad
      <h2 className="text-lg font-semibold tracking-tight">Section</h2> // bad
      <p className="max-w-md text-sm text-muted-foreground">Muted</p> // bad
      <span className="truncate text-xs text-muted-foreground">Caption</span> // bad
      <div className="flex items-center gap-3">Row</div> // bad
      <div className="flex flex-wrap items-center justify-between">Row</div> // bad
      <p className="text-sm">Plain size</p>
      <span className={tone}>Dynamic</span>
      <div className="flex flex-col items-center gap-2">Column</div>
      <div className="flex items-center justify-center">Centred</div>
      <div className="inline-flex items-center">Inline</div>
      <legend className="text-sm text-muted-foreground">Legend</legend>
    </section>
  );
}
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
  return <section onClick={onClick}>{width + read.length + ssrSafe.toString()}</section>;
}
function helper() {
  return window.innerWidth;
}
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
  "convex/raw-builders.ts": {
    rule: "no-raw-convex-functions",
    source: `
import {
  query, // bad
  mutation as rawMutation, // bad
  action, // bad
  internalQuery,
  internalMutation,
  internalAction,
  httpAction,
  env,
  type QueryCtx,
  type MutationCtx,
  type ActionCtx,
} from "@/convex/_generated/server";
import { query as relativeQuery } from "./_generated/server"; // bad
import * as server from "@/convex/_generated/server"; // bad
import type { query as QueryType } from "@/convex/_generated/server";
export { mutation } from "@/convex/_generated/server"; // bad
export * from "@/convex/_generated/server"; // bad
export type { QueryCtx as ExportedQueryCtx } from "@/convex/_generated/server";
import { memberQuery, memberMutation, publicQuery } from "@/convex/lib/functions";
`,
  },
  "convex/lib/functions.ts": {
    rule: "no-raw-convex-functions",
    source: `
import { action, mutation, query } from "@/convex/_generated/server";
export { action, mutation, query };
`,
  },
  "src/suppressions.ts": {
    rule: "require-suppression-reason",
    source: `
// oxlint-disable-next-line huia/render-pure -- the fixture needs the directive.
const explained = "ok";
/* @ts-expect-error -- the fixture is deliberately invalid */
const typed: number = "text";
// oxlint-disable-next-line huia/render-pure -- one reason covers the stack.
/* @ts-expect-error -- the fixture is deliberately invalid */
const sharedReason: number = "text";
// oxlint-disable-next-line huia/render-pure // bad
const unexplained = "bad";
/* oxlint-disable huia/render-pure */ // bad
const fileWide = "bad";
/* oxlint-enable huia/render-pure */
/* @ts-expect-error */ // bad
const tsBlock: number = "text";
// @ts-ignore // bad
const tsLine: number = "text";
// @ts-nocheck -- the fixture deliberately disables checking
const tsExplained: number = "text";
const second = 2; // oxlint-disable-line huia/render-pure // bad
// fallow-ignore-next-line complexity -- the fixture needs the directive.
const fallowExplained = "ok";
// fallow-ignore-next-line complexity // bad
const fallowUnexplained = "bad";
// fallow-ignore-file unused-file // bad
const fallowFile = "bad";
`,
  },
  "src/no-comments.ts": {
    rule: "no-comments",
    source: `
// narration // bad
const one = 1;
/* narration */ // bad
const two = 2;
const three = 3; // narration // bad
// The retry loop backs off because the emulator rejects bursts. // bad
// A request that fails twice is retried with a doubled delay.
const four = 3;
// https://github.com/blairlabs/huia/issues/1
const linked = 4;
// Upstream bug: https://github.com/blairlabs/huia/issues/2
const linkedWithLabel = 5;
// The retry loop backs off because the emulator rejects bursts, see https://github.com/blairlabs/huia/issues/3. // bad
const proseWithUrl = 6;
// SPDX-License-Identifier: MIT
// @license MIT
// vp migrate: merged .oxlintrc.json (fixture).
const licensed = 7;
/// <reference types="node" />
// @vitest-environment node
// oxlint-disable-next-line huia/no-comments -- the fixture needs the directive.
// eslint-disable-next-line huia/no-comments -- the fixture needs the directive.
// @ts-expect-error -- the fixture is deliberately invalid
// prettier-ignore
// fallow-ignore-next-line complexity -- the fixture needs the directive.
// SAFETY: the fixture marks an allowlisted comment.
const asserted = { safe: true } as { readonly safe: true };
declare const maybeDefined: string | undefined;
// SAFETY: the non-null assertion is safe after the guard.
const definite = maybeDefined!;
const sameLine = 1 as number; // SAFETY: the fixture marks an allowlisted comment.
// SAFETY: the fixture spans a directive.
// eslint-disable-next-line typescript/no-unsafe-type-assertion -- the fixture needs the directive.
const afterDirective = "ok" as string;
// SAFETY: the fixture's assertion starts on the next line of the statement.
const spansLines =
  maybeDefined as string;
const closesLater = (
  maybeDefined
)!; // SAFETY: the fixture closes a multi-line assertion.
// SAFETY: a const assertion is not a type assertion. // bad
const constant = [1] as const;
// SAFETY: no assertion follows this comment. // bad
const plain = 8;
/**
 * @vitest-environment jsdom
 */
/**
 * @jest-environment node
 */
/* @vitest-environment node */
/** A documented value. */
const documented = 9;
/**
 * A documented export.
 *
 * @returns The answer.
 */
export function answer(): number {
  return documented;
}
/* a plain block is not JSDoc */ // bad
const allowed = [
  one,
  two,
  three,
  four,
  linked,
  linkedWithLabel,
  licensed,
  asserted,
  definite,
  sameLine,
  afterDirective,
  spansLines,
  closesLater,
  constant,
  plain,
];
`,
  },
  "src/routes/long.ts": {
    rule: "route-max-lines",
    source: longRouteSource,
  },
  "src/routes/boundary.ts": {
    rule: "route-max-lines",
    source: boundaryRouteSource,
  },
  "src/features/example/example-form.ts": {
    rule: "no-number-coercion",
    source: `
const whole = Number("1"); // bad
const float = parseFloat("1.5"); // bad
const int = parseInt("2", 10); // bad
const memberFloat = Number.parseFloat("1.5"); // bad
const memberInt = Number.parseInt("2", 10); // bad
const checked = Number.isInteger(whole);
const label = String(float);
const shadow = { Number: (value: string) => value }.Number("1");
`,
  },
  "src/features/example/example-feedback.tsx": {
    rule: "ui-library-feedback",
    source: `
export function Feedback({ failed, error }: { failed: boolean; error: string }) {
  return (
    <section>
      <p role="alert">{error}</p> // bad
      <Text role={"alert"}>{error}</Text> // bad
      <span className="text-sm text-destructive">{error}</span> // bad
      <span className="text-destructive-foreground">{error}</span> // bad
      <span className="hover:text-destructive/80">{error}</span> // bad
      <span className={cn("text-xs", failed && "text-destructive-foreground")}>{error}</span> // bad
      <span className={\`text-xs \${failed ? "text-destructive" : ""}\`}>{error}</span> // bad
      <Alert variant="error" role="alert">{error}</Alert>
      <FieldError match role="alert">{error}</FieldError>
      <ui.FieldError role="alert">{error}</ui.FieldError>
      <p role="status">{error}</p>
      <span className="bg-destructive/4 text-destructive-like">{error}</span>
      <span className={failed ? "text-muted-foreground" : "text-foreground"}>{error}</span>
    </section>
  );
}
`,
  },
  "convex/lib/errors.ts": {
    rule: "tagged-error-class",
    source: `
import { Data } from "effect";
import { ConvexError as RemoteError } from "convex/values";
import * as values from "convex/values";
import { Error as DataError } from "effect/Data";
class PlainError extends Error {} // bad
export class RangeFailure extends RangeError {} // bad
const Anonymous = class extends TypeError {}; // bad
const Global = class extends globalThis.SyntaxError {}; // bad
class Remote extends RemoteError<{ code: string }> {} // bad
class Namespaced extends values.ConvexError<string> {} // bad
export default class extends AggregateError {} // bad
export class EventClosed extends Data.TaggedError("EventClosed")<{ readonly eventId: string }> {}
class Untagged extends Data.Error<{ readonly reason: string }> {}
class Imported extends DataError<{ readonly reason: string }> {}
class Service extends Base {}
class Plain {}
function shadowed(Error: new () => object) {
  return class extends Error {};
}
`,
  },
  "convex/lib/errors.test.ts": {
    rule: "tagged-error-class",
    source: `
class FixtureError extends Error {}
const failure = new FixtureError();
`,
  },
  "src/components/ui/example-alert.tsx": {
    rule: "ui-library-feedback",
    source: `
export function ExampleAlert({ error }: { error: string }) {
  return (
    <div role="alert" className="text-destructive-foreground">
      {error}
    </div>
  );
}
`,
  },
};

type Diagnostic = {
  code: string;
  filename: string;
  message: string;
  labels: { span: { line: number } }[];
};

function isDiagnostic(value: unknown): value is Diagnostic {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    typeof value.code === "string" &&
    "filename" in value &&
    typeof value.filename === "string" &&
    "message" in value &&
    typeof value.message === "string" &&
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
  workDir = mkdtempSync(path.join(tmpdir(), "huia-oxlint-"));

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
      rules: Object.fromEntries(RULES.map((rule) => [`huia/${rule}`, "error"])),
    }),
  );

  let output: string;

  try {
    output = execFileSync(oxlintBin, ["--config=.oxlintrc.json", "--format=json", "."], {
      cwd: workDir,
      encoding: "utf8",
    });
  } catch (error) {
    output = stdoutOf(error);
  }

  diagnostics = parseDiagnostics(output);
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

function reportedLines(file: string, rule: string): number[] {
  return diagnostics
    .filter((d) => d.filename === file && d.code === `huia(${rule})`)
    .map((d) => d.labels[0].span.line)
    .toSorted((a, b) => a - b);
}

function markedLines(file: string): number[] {
  return FIXTURES[file].source
    .split("\n")
    .flatMap((line, index) => (line.endsWith("// bad") ? [index + 1] : []));
}

describe("huia oxlint rules", () => {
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

  it("ui-library-feedback names the library components to use", () => {
    const messages = new Set(
      diagnostics.filter((d) => d.code === "huia(ui-library-feedback)").map((d) => d.message),
    );

    expect([...messages]).toEqual([
      'Use `Alert` from `@/components/ui/alert` for messages, `FieldError` from `@/components/ui/field` (or `InlineFieldError` outside a `Field`) for field errors, or `<Text variant="error">` for a status shown in red.',
    ]);
  });

  it("tagged-error-class names the Data.TaggedError declaration to write", () => {
    const messages = diagnostics
      .filter((d) => d.code === "huia(tagged-error-class)")
      .map((d) => d.message);

    expect(messages).toContain(
      'Declare this error as `class RangeFailure extends Data.TaggedError("RangeFailure")<{ ... }> {}` with Data from "effect" instead of extending RangeError, and return it in a Result or an Effect failure. Throw defects with shouldNeverHappen or casesHandled from @/shared/defects.',
    );
    expect(
      messages.some((message) =>
        message.includes('class MyError extends Data.TaggedError("MyError")'),
      ),
    ).toBe(true);
  });

  it("no-raw-convex-functions names the guarded builders module in its message", () => {
    const messages = diagnostics
      .filter((d) => d.code === "huia(no-raw-convex-functions)")
      .map((d) => d.message);

    expect(messages.length).toBeGreaterThan(0);
    expect(messages.every((message) => message.includes("@/convex/lib/functions"))).toBe(true);
  });

  it("reports nothing outside the fixtures it is meant for", () => {
    const unexpected = diagnostics.filter(
      (d) =>
        !d.code.startsWith("huia(") ||
        FIXTURES[d.filename]?.rule !== d.code.slice("huia(".length, -1),
    );

    expect(unexpected).toEqual([]);
  });
});
