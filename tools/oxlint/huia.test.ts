// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { itemAt } from "@/shared/item-at-test-helper";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const oxlintBin = path.join(repoRoot, "node_modules/.bin/oxlint");

/** A file to lint for one rule: that rule must report exactly the lines that end in `// bad`. */
type Fixture = { rule: string; source: string };

const RULES = [
  "design-token-colors",
  "shared-module-purity",
  "render-pure",
  "single-email-path",
  "no-raw-convex-functions",
  "require-suppression-reason",
  "no-comments",
  "text-and-row-primitives",
  "no-number-coercion",
  "no-bespoke-styles",
  "ui-library-feedback",
  "icon-alignment",
  "tagged-error-class",
  "no-convex-error-in-client-or-shared",
  "no-raw-json-parse",
  "effect-log-fields",
  "single-sdk-adapter",
  "no-mid-stack-process-exit",
  "no-untyped-error-throw",
] as const;

const tailwindTheme = readFileSync(
  path.join(repoRoot, "node_modules/tailwindcss/theme.css"),
  "utf8",
);

const paletteNames = [
  ...new Set([...tailwindTheme.matchAll(/--color-([a-z]+)-500:/g)].map((match) => match[1])),
];

const FIXTURES = {
  "src/components/palette-examples.ts": {
    rule: "huia/design-token-colors",
    source: paletteNames
      .map((name) => `const ${name} = "bg-${name}-500 var(--color-${name}-200)"; // bad`)
      .join("\n"),
  },
  "src/components/color-examples.tsx": {
    rule: "huia/design-token-colors",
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
    rule: "huia/shared-module-purity",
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
import type Stripe from "stripe"; // bad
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
    rule: "huia/shared-module-purity",
    source: `
import { z } from "zod";
import { HEX_COLOR } from "../color";
import { readFileSync } from "node:fs"; // bad
import { api } from "@/convex/_generated/api"; // bad
`,
  },
  "src/bespoke-styles.tsx": {
    rule: "huia/no-bespoke-styles",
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
    rule: "huia/icon-alignment",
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
    rule: "huia/icon-alignment",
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
    rule: "huia/text-and-row-primitives",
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
    rule: "huia/render-pure",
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
    rule: "huia/single-email-path",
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
    rule: "huia/no-raw-convex-functions",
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
    rule: "huia/no-raw-convex-functions",
    source: `
import { action, mutation, query } from "@/convex/_generated/server";
export { action, mutation, query };
`,
  },
  "src/suppressions.ts": {
    rule: "huia/require-suppression-reason",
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
    rule: "huia/no-comments",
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
  "src/features/example/example-form.ts": {
    rule: "huia/no-number-coercion",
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
    rule: "huia/ui-library-feedback",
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
    rule: "huia/tagged-error-class",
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
  "src/features/example/qualified-errors.ts": {
    rule: "huia/tagged-error-class",
    source: `
import * as values from "convex/values";
class BrowserAbort extends window.DOMException {} // bad
class GlobalAbort extends globalThis.DOMException {} // bad
class Namespaced extends values.ConvexError<string> {} // bad
function shadowedNamespace(values: { ConvexError: new () => object }) {
  return class extends values.ConvexError {};
}
function shadowedGlobal(globalThis: { Error: new () => object }) {
  return class extends globalThis.Error {};
}
function shadowedWindow(window: { Error: new () => object }) {
  return class extends window.Error {};
}
`,
  },
  "convex/lib/errors.test.ts": {
    rule: "huia/tagged-error-class",
    source: `
class FixtureError extends Error {}
const failure = new FixtureError();
`,
  },
  "src/features/example/convex-error.ts": {
    rule: "huia/no-convex-error-in-client-or-shared",
    source: `
import { ConvexError } from "convex/values";
import { ConvexError as RemoteError } from "convex/values";
import * as values from "convex/values";
const rejected = new ConvexError("Registration is closed"); // bad
const aliased = new RemoteError({ code: "closed" }); // bad
const namespaced = new values.ConvexError("closed"); // bad
function reject() {
  throw new ConvexError("closed"); // bad
}
function classify(cause: unknown) {
  return cause instanceof ConvexError || cause instanceof values.ConvexError;
}
function shadowed(ConvexError: new (message: string) => object) {
  return new ConvexError("local");
}
`,
  },
  "src/features/example/convex-error-aliases.ts": {
    rule: "huia/no-convex-error-in-client-or-shared",
    source: `
import { ConvexError } from "convex/values";
import * as values from "convex/values";
const Rejection = ConvexError;
const rejected = new Rejection("closed"); // bad
const computed = new values["ConvexError"]("closed"); // bad
const Local = class {};
const local = new Local();
function shadowed(values: Record<string, new (message: string) => object>) {
  return new values["ConvexError"]("local");
}
`,
  },
  "shared/rejections.ts": {
    rule: "huia/no-convex-error-in-client-or-shared",
    source: `
import { ConvexError } from "convex/values";
export const rejected = new ConvexError("closed"); // bad
`,
  },
  "convex/rejections.ts": {
    rule: "huia/no-convex-error-in-client-or-shared",
    source: `
import { ConvexError } from "convex/values";
throw new ConvexError("Registration is closed");
`,
  },
  "src/features/example/convex-error.test.ts": {
    rule: "huia/no-convex-error-in-client-or-shared",
    source: `
import { ConvexError } from "convex/values";
const fixture = new ConvexError("closed");
`,
  },
  "scripts/lib/read-config.ts": {
    rule: "huia/no-raw-json-parse",
    source: `
const config = JSON.parse(text); // bad
const revived = JSON.parse(text, reviver); // bad
const global = globalThis.JSON.parse(text); // bad
const records = lines.map(JSON.parse); // bad
const { parse } = JSON; // bad
const { parse: decode, stringify } = JSON; // bad
const alias = JSON.parse; // bad
const applied = JSON.parse.call(null, text); // bad
const computed = JSON["parse"](text); // bad
const { stringify: serialise } = JSON;
const schemaParse = configSchema.parse;
for (const { line } of entries) serialise(line);
const serialised = JSON.stringify(config);
const parsed = parseJson(text);
const validated = configSchema.parse(config);
function shadowed(JSON: { parse: (text: string) => string }) {
  return JSON.parse("local");
}
`,
  },
  "shared/json.ts": {
    rule: "huia/no-raw-json-parse",
    source: `
export function parseJson(text: string) {
  return JSON.parse(text);
}
`,
  },
  "scripts/lib/read-config.test.ts": {
    rule: "huia/no-raw-json-parse",
    source: `
const fixture = JSON.parse("{}");
`,
  },
  "convex/emailLogs.ts": {
    rule: "huia/effect-log-fields",
    source: `
import { Effect } from "effect";
const rejected = Effect.logError("Email could not be sent", { err: cause }); // bad
const accepted = Effect.logError("Email could not be sent", { deliveryId } satisfies LogFields);
const helper = Effect.logError("Email could not be sent", stripeFailureFields(error));
`,
  },
  "src/features/example/sdk-imports.ts": {
    rule: "huia/single-sdk-adapter",
    source: `
import { Stripe } from "stripe"; // bad
import Papa from "papaparse"; // bad
import * as fontkit from "fontkit"; // bad
import { Document } from "@react-pdf/renderer"; // bad
import { readBarcodes } from "zxing-wasm/reader"; // bad
import QRCode from "qrcode"; // bad
import "altcha"; // bad
import { State } from "altcha/types"; // bad
import { createChallenge } from "altcha-lib"; // bad
import { type Font, type Glyph } from "fontkit";
import type StripeTypes from "stripe";
import type * as ZxingReader from "zxing-wasm/reader";
import type { Challenge } from "altcha-lib/types";
import { toCsv } from "@/lib/csv";
import { stripeLabel } from "./stripe";
import terminal from "qrcode-terminal";
export { parse } from "papaparse"; // bad
export * from "qrcode"; // bad
export type { ParseResult } from "papaparse";
export { type Stripe as StripeClient } from "stripe";
export { type ParseConfig, unparse } from "papaparse"; // bad
const fontkitModule = import("fontkit"); // bad
const widget = import("altcha"); // bad
`,
  },
  "src/features/example/sdk-requires.ts": {
    rule: "huia/single-sdk-adapter",
    source: `
import Stripe = require("stripe"); // bad
import type StripeTypes = require("stripe");
const Papa = require("papaparse"); // bad
const fontkit = import(\`fontkit\`); // bad
const dynamic = import(\`\${name}\`);
const local = require("./stripe");
function shadowed(require: (source: string) => object) {
  return require("stripe");
}
`,
  },
  "convex/checkouts/stripe.ts": {
    rule: "huia/single-sdk-adapter",
    source: `
import { Stripe } from "stripe";
`,
  },
  "convex/checkouts/stripe.test.ts": {
    rule: "huia/single-sdk-adapter",
    source: `
import { Stripe } from "stripe";
`,
  },
  "src/lib/csv.ts": {
    rule: "huia/single-sdk-adapter",
    source: `
import Papa from "papaparse";
`,
  },
  "src/features/badges/badge-text-metrics.ts": {
    rule: "huia/single-sdk-adapter",
    source: `
const fontkit = import("fontkit");
`,
  },
  "src/lib/pdf-renderer.ts": {
    rule: "huia/single-sdk-adapter",
    source: `
const renderer = import("@react-pdf/renderer");
`,
  },
  "src/features/badges/pdf/badge-document.tsx": {
    rule: "huia/single-sdk-adapter",
    source: `
import { Document, Page } from "@react-pdf/renderer";
`,
  },
  "src/features/door-list/pdf/door-list-document.tsx": {
    rule: "huia/single-sdk-adapter",
    source: `
import { Document, Page } from "@react-pdf/renderer";
`,
  },
  "src/features/check-in/qr-decoder.worker.ts": {
    rule: "huia/single-sdk-adapter",
    source: `
import { readBarcodes } from "zxing-wasm/reader";
import wasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";
`,
  },
  "scripts/bench-qr-decoder.ts": {
    rule: "huia/single-sdk-adapter",
    source: `
import QRCode from "qrcode";
import { readBarcodes } from "zxing-wasm/reader";
import Papa from "papaparse"; // bad
`,
  },
  "src/lib/qr-encoding.ts": {
    rule: "huia/single-sdk-adapter",
    source: `
import QRCodeLib from "qrcode";
`,
  },
  "src/features/verification/altcha-widget.tsx": {
    rule: "huia/single-sdk-adapter",
    source: `
import { State } from "altcha/types";
const widget = import("altcha");
const solver = import("altcha-lib"); // bad
`,
  },
  "convex/lib/altcha.ts": {
    rule: "huia/single-sdk-adapter",
    source: `
import { createChallenge } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/web/pbkdf2";
import "altcha"; // bad
`,
  },
  "deploy/cli/steps/example.ts": {
    rule: "huia/no-mid-stack-process-exit",
    source: `
process.exit(1); // bad
if (failed) process.exit(2); // bad
globalThis.process.exit(1); // bad
process.exitCode = 1;
function shadowed(process: { exit: (code: number) => void }) {
  process.exit(0);
}
`,
  },
  "scripts/lib/example.ts": {
    rule: "huia/no-mid-stack-process-exit",
    source: `
process.exit(1); // bad
`,
  },
  "scripts/lib/imported-exit.ts": {
    rule: "huia/no-mid-stack-process-exit",
    source: `
import process from "node:process";
import * as nodeProcess from "process";
import { default as defaultProcess, exit, exit as quit, argv } from "node:process";
import { exit as closeWindow } from "./window";
process.exit(1); // bad
nodeProcess.exit(1); // bad
defaultProcess.exit(1); // bad
exit(1); // bad
quit(2); // bad
process["exit"](1); // bad
closeWindow(1);
argv.slice(2);
function shadowed(exit: (code: number) => void) {
  exit(0);
}
`,
  },
  "deploy/cli/main.ts": {
    rule: "huia/no-mid-stack-process-exit",
    source: `
process.exit(1);
`,
  },
  "scripts/lib/cli.ts": {
    rule: "huia/no-mid-stack-process-exit",
    source: `
process.exit(1);
`,
  },
  "scripts/lib/processes.ts": {
    rule: "huia/no-mid-stack-process-exit",
    source: `
process.exit(1);
`,
  },
  "scripts/db.ts": {
    rule: "huia/no-mid-stack-process-exit",
    source: `
process.exit(1);
`,
  },
  "scripts/lib/example.test.ts": {
    rule: "huia/no-mid-stack-process-exit",
    source: `
process.exit(1);
`,
  },
  "convex/lib/example-throws.ts": {
    rule: "huia/no-untyped-error-throw",
    source: `
throw new Error("boom"); // bad
function fail() {
  throw Error("boom"); // bad
}
const reject = (cause: unknown) => {
  throw new Error("wrapped", { cause }); // bad
};
const notThrown = new Error("not thrown");
throw shouldNeverHappen("defect");
throw cause;
throw new ConvexError("rejected");
function shadowed(Error: new (message: string) => object) {
  throw new Error("local");
}
`,
  },
  "convex/lib/qualified-throws.ts": {
    rule: "huia/no-untyped-error-throw",
    source: `
throw new globalThis.Error("boom"); // bad
const failure = new Error("boom");
throw failure; // bad
function fail() {
  const error = Error("boom");
  throw error; // bad
}
const defect = shouldNeverHappen("defect");
throw defect;
function shadowed(globalThis: { Error: new (message: string) => object }) {
  throw new globalThis.Error("local");
}
`,
  },
  "scripts/example.ts": {
    rule: "huia/no-untyped-error-throw",
    source: `
throw new Error("Usage: node scripts/example.ts <command>"); // bad
`,
  },
  "shared/defects.ts": {
    rule: "huia/no-untyped-error-throw",
    source: `
export function shouldNeverHappen(message: string): never {
  throw new Error(message);
}
`,
  },
  "convex/test/fixtures.ts": {
    rule: "huia/no-untyped-error-throw",
    source: `
throw new Error("Fixture missing");
`,
  },
  "src/features/mcp/mcp-test-helper.ts": {
    rule: "huia/no-untyped-error-throw",
    source: `
throw new Error("Organisation not found");
`,
  },
  "convex/lib/example-throws.test.ts": {
    rule: "huia/no-untyped-error-throw",
    source: `
throw new Error("Expected a paid Checkout");
`,
  },
  "src/components/ui/example-alert.tsx": {
    rule: "huia/ui-library-feedback",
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
} satisfies Record<string, Fixture>;

const EFFECT_FIXTURES = {
  "src/effect/tagged-construction.ts": {
    rule: "anti-slop-effect/no-manual-tagged-construction",
    source: `
import { Match } from "effect";
const literal = { _tag: "Failure" }; // bad
const matcher = Match.type<Value>().pipe(
  Match.when({ _tag: "A" }, () => 1),
  Match.whenOr({ _tag: "B" }, { _tag: "C" }, () => 2),
  Match.whenAnd({ _tag: "D" }, { value: 1 }, () => 3),
  Match.when({ error: { _tag: "E" } }, () => 4),
  Match.not({ _tag: "F" }, () => 5),
  Match.when({ _tag: "H" }, () => ({ _tag: "I" })), // bad
  Match.when({ error: { _tag: "J" } } satisfies Value, () => 6),
  Match.whenOr({ _tag: "K" } as const, [{ _tag: "L" }] as const, () => 7),
  Match.when({ _tag: "M" }, () => ({ _tag: "N" }) satisfies Value), // bad
  Match.when({ _tag: "O" }, () => ({ _tag: "P" }) as const), // bad
  Match.orElse(() => ({ _tag: "G" })), // bad
);
`,
  },
  "src/effect/tag-comparison.ts": {
    rule: "anti-slop-effect/no-manual-tag-comparison",
    source: `
const direct = value._tag === "A"; // bad
const optional = value?._tag === "A"; // bad
const optionalNested = value?.failure?._tag !== "B"; // bad
const optionalBracket = value?.["_tag"] === "C"; // bad
const other = value?.kind === "A";
switch (value?._tag) { // bad
  default:
}
`,
  },
  "src/effect/effect-error-tag.ts": {
    rule: "anti-slop-effect/no-manual-effect-error-tag",
    source: `
import { Effect } from "effect";
const handled = Effect.catch(program, (error) =>
  error?._tag === "NotFound" ? Effect.succeed(1) : Effect.fail(error), // bad
);
`,
  },
  "src/effect/effect-error-reason.ts": {
    rule: "anti-slop-effect/no-manual-effect-error-tag",
    source: `
import { Effect } from "effect";
const plain = Effect.catch(program, (error) =>
  error?.reason?._tag === "Timeout" ? Effect.succeed(1) : Effect.fail(error), // bad
);
const grouped = Effect.catch(program, (error) =>
  (error?.reason)?._tag === "Timeout" ? Effect.succeed(1) : Effect.fail(error), // bad
);
`,
  },
  "src/effect/service-imports.ts": {
    rule: "anti-slop-effect/no-service-constructor-imports",
    source: `
import { makeMailer } from "@/features/mail/mailer"; // bad
import type { makeStore } from "@/features/store";
import { type makeQueue } from "./queue";
import { type Thing, makeClock } from "./clock"; // bad
`,
  },
  "src/effect/runtime.test.ts": {
    rule: "anti-slop-effect/no-manual-effect-runtime-in-tests",
    source: `
import { it } from "@effect/vitest";
import { Effect, ManagedRuntime } from "effect";
it.effect("returned", () => Effect.succeed(1));
test("run by hand", async () => {
  await Effect.runPromise(program); // bad
  await Effect.runPromiseExit(program); // bad
  Effect.runSync(program); // bad
  Effect["runFork"](program); // bad
  await program.pipe(Effect.runPromise); // bad
  ManagedRuntime.make(layer); // bad
  runner.runPromise(program);
});
`,
  },
  "src/effect/runtime.ts": {
    rule: "anti-slop-effect/no-manual-effect-runtime-in-tests",
    source: `
import { Effect } from "effect";
export const main = () => Effect.runPromise(program);
`,
  },
  "src/effect/effect-fn.ts": {
    rule: "anti-slop-effect/prefer-effect-fn",
    source: `
import { Effect } from "effect";
function declared(id: string) { // bad
  return Effect.gen(function* () { return id; });
}
const arrow = (id: string) => Effect.gen(function* () { return id; }); // bad
const piped = () => Effect.gen(function* () {}).pipe(Effect.asVoid); // bad
const service = {
  load: () => Effect.gen(function* () {}), // bad
};
const converted = Effect.fnUntraced(function* (id: string) { return id; });
const program = Effect.gen(function* () {});
function preparesFirst(ids: string[]) {
  const copy = [...ids];
  return Effect.gen(function* () { return copy; });
}
const inline = Effect.suspend(() => Effect.gen(function* () {}));
`,
  },
} satisfies Record<string, Fixture>;

const BARREL_SOURCES = {
  "src/features/example/star.ts": `
export * from "@/shared/color"; // bad
export type * from "@/shared/limits"; // bad
export * as phone from "@/shared/phone"; // bad
export const own = 1;
`,
  "shared/star-only.ts": `
export * from "@/shared/color"; // bad
`,
  "convex/lib/named.ts": `
"use node";
export { HEX_COLOR } from "@/shared/color"; // bad
export type { PhoneCountry } from "@/shared/phone";
`,
  "src/features/example/imported.ts": `
import { HEX_COLOR } from "@/shared/color";
import limits, * as phone from "@/shared/phone";
export { HEX_COLOR, phone }; // bad
export default limits;
`,
  "src/features/example/index.ts": `export const own = 1; // bad`,
  "convex/example/index.ts": `export const own = 1; // bad`,
  "shared/example/index.d.ts": `export type Own = string; // bad`,
  "shared/index.tsx": `export const own = 1; // bad`,
  "src/routes/dashboard/index.tsx": `export const own = 1;`,
  "src/routes/dashboard/barrel.ts": `export { own } from "@/routes/dashboard/index"; // bad`,
  "shared/own-code.ts": `
import { HEX_COLOR } from "@/shared/color";
export { HEX_COLOR };
export { isPhoneCountry } from "@/shared/phone";
export const own = 1;
`,
  "shared/own-type.ts": `
export type { PhoneCountry } from "@/shared/phone";
export type Own = string;
`,
  "src/features/example/own-list.ts": `
import { HEX_COLOR } from "@/shared/color";
const own = 1;
export { HEX_COLOR, own };
`,
  "src/features/example/styled-re-export.ts": `
import "@/features/example/styles.css";
export { ExampleMap } from "@/components/ui/map";
`,
  "src/features/example/side-effect.ts": `
import "@/features/example/styles.css";
`,
  "src/features/example/index.test.ts": `
const own = 1;
`,
};

const MOCKING_FIXTURES = Object.fromEntries(
  ["vitest", "vite-plus/test", "@effect/vitest"].map((module) => [
    `src/mocking-${module.replaceAll("/", "-")}.test.ts`,
    {
      rule: "anti-slop/no-module-mocking",
      source: `
import { vi } from "${module}";
vi.mock("./clock"); // bad
vi.fn();
`,
    },
  ]),
);

const CAPPED_RUNTIME_FIXTURES = {
  "src/effect/capped.test.ts": {
    rule: "anti-slop-effect/no-manual-effect-runtime-in-tests",
    source: `
await Effect.runPromise(first);
Effect.runSync(second);
await Effect.runPromise(third); // bad
`,
  },
} satisfies Record<string, Fixture>;

type RuleSetting = "error" | ["error", { maxOccurrences: number }];

/** Each group is linted in its own directory with only its rules on. */
const GROUPS = {
  huia: {
    rules: Object.fromEntries(RULES.map((rule) => [`huia/${rule}`, "error"])),
    fixtures: FIXTURES,
  },
  barrel: {
    rules: { "huia/no-barrel-file": "error" },
    fixtures: Object.fromEntries(
      Object.entries(BARREL_SOURCES).map(([file, source]) => [
        file,
        { rule: "huia/no-barrel-file", source },
      ]),
    ),
  },
  effect: {
    rules: Object.fromEntries(Object.values(EFFECT_FIXTURES).map(({ rule }) => [rule, "error"])),
    fixtures: EFFECT_FIXTURES,
  },
  capped: {
    rules: {
      "anti-slop-effect/no-manual-effect-runtime-in-tests": ["error", { maxOccurrences: 2 }],
    },
    fixtures: CAPPED_RUNTIME_FIXTURES,
  },
  mocking: {
    rules: { "anti-slop/no-module-mocking": "error" },
    fixtures: MOCKING_FIXTURES,
  },
} satisfies Record<
  string,
  { rules: Record<string, RuleSetting>; fixtures: Record<string, Fixture> }
>;

const CASES = Object.entries(GROUPS).flatMap(([group, { fixtures }]) =>
  Object.entries<Fixture>(fixtures).map(([file, { rule, source }]) => ({
    rule,
    source,
    file,
    lintedPath: `${group}/${file}`,
    code: `${rule.replace("/", "(")})`,
  })),
);

const LintReport = z.object({
  diagnostics: z.array(
    z.object({
      code: z.string(),
      filename: z.string(),
      message: z.string(),
      labels: z.array(z.object({ span: z.object({ line: z.number() }) })),
    }),
  ),
});

function markedLinesOf(source: string): number[] {
  return source.split("\n").flatMap((line, index) => (line.endsWith("// bad") ? [index + 1] : []));
}

let workDir: string;
let lintOutput: string;
let diagnostics: z.infer<typeof LintReport>["diagnostics"];

beforeAll(() => {
  workDir = mkdtempSync(path.join(tmpdir(), "huia-oxlint-"));

  for (const { lintedPath, source } of CASES) {
    mkdirSync(path.dirname(path.join(workDir, lintedPath)), { recursive: true });
    writeFileSync(path.join(workDir, lintedPath), source.replaceAll(/ *\/\/ bad$/gmu, ""));
  }

  writeFileSync(
    path.join(workDir, ".oxlintrc.json"),
    JSON.stringify({
      plugins: [],
      categories: { correctness: "off" },
      env: { browser: true, es2024: true, node: true },
      jsPlugins: [
        "tools/oxlint/huia.mjs",
        "tools/oxlint/anti-slop/index.ts",
        "tools/oxlint/anti-slop/effect/index.ts",
      ].map((plugin) => path.join(repoRoot, plugin)),
      overrides: Object.entries(GROUPS).map(([group, { rules }]) => ({
        files: [`${group}/**`],
        rules,
      })),
    }),
  );

  lintOutput = spawnSync(oxlintBin, ["--config=.oxlintrc.json", "--format=json", "."], {
    cwd: workDir,
    encoding: "utf8",
  }).stdout;
  diagnostics = LintReport.parse(JSON.parse(lintOutput)).diagnostics;
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

function reportedLines(lintedPath: string, code: string): number[] {
  return diagnostics
    .flatMap((d) =>
      d.filename === lintedPath && d.code === code ? [itemAt(d.labels, 0).span.line] : [],
    )
    .toSorted((a, b) => a - b);
}

function messagesOf(code: string): string[] {
  return diagnostics.filter((d) => d.code === code).map((d) => d.message);
}

describe("oxlint plugin rules", () => {
  for (const { rule, file, lintedPath, code, source } of CASES) {
    it(`${rule} reports exactly the marked lines of ${file}`, () => {
      expect(reportedLines(lintedPath, code)).toEqual(markedLinesOf(source));
    });
  }

  it("runs every rule on every fixture without crashing", () => {
    expect(lintOutput).not.toContain("Error running JS plugin");
  });

  it("every huia rule has at least one positive fixture", () => {
    const rules = [...RULES, "no-barrel-file"];

    const rulesWithPositives = rules.filter((rule) =>
      CASES.some(
        (fixture) => fixture.rule === `huia/${rule}` && markedLinesOf(fixture.source).length > 0,
      ),
    );

    expect(rulesWithPositives).toEqual(rules);
  });

  it("reports nothing outside the fixtures it is meant for", () => {
    const expectedCode = new Map(CASES.map(({ lintedPath, code }) => [lintedPath, code]));
    const unexpected = diagnostics.filter((d) => expectedCode.get(d.filename) !== d.code);

    expect(unexpected).toEqual([]);
  });

  it("tagged-error-class names the Data.TaggedError declaration to write", () => {
    const messages = messagesOf("huia(tagged-error-class)");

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
    const messages = messagesOf("huia(no-raw-convex-functions)");

    expect(messages.length).toBeGreaterThan(0);
    expect(messages.every((message) => message.includes("@/convex/lib/functions"))).toBe(true);
  });

  it("single-sdk-adapter names the adapter module that owns the SDK", () => {
    const messages = messagesOf("huia(single-sdk-adapter)");

    expect(messages).toContain(
      'Call the adapter in convex/checkouts/stripe.ts instead of importing "stripe" here, so one module owns the stripe SDK and translates its failures into typed values. A type-only import is fine.',
    );
    expect(
      messages.some((message) =>
        message.startsWith(
          "Call the adapter in src/lib/pdf-renderer.ts or src/features/badges/pdf/** or src/features/door-list/pdf/** instead",
        ),
      ),
    ).toBe(true);
  });

  it("no-manual-effect-error-tag points a grouped optional reason tag at catchReason", () => {
    const messages = diagnostics
      .filter(
        (d) =>
          d.filename === "effect/src/effect/effect-error-reason.ts" &&
          d.code === "anti-slop-effect(no-manual-effect-error-tag)",
      )
      .map((d) => d.message);

    expect(messages).toHaveLength(2);
    expect(messages.every((message) => message.includes("Effect.catchReason"))).toBe(true);
  });
});
