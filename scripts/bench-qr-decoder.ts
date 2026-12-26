/// <reference types="node" />
import jsQR from "jsqr";
import QRCode from "qrcode";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import type { ReaderOptions } from "zxing-wasm/reader";
import { Config, Console, Data, Effect, FileSystem, Schema } from "effect";
import { Command } from "effect/cli";
import { shouldNeverHappen } from "../shared/defects.ts";
import { exitWith, runCommandLine, runScript } from "./lib/cli.ts";
import { configErrorMessage } from "./lib/configError.ts";
import { dieWithErrno } from "./lib/errno.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const PAYLOAD = "events-ticket:v1:j57f8wzdn3f4xxd6m6byv97gxn7k5t2h:12345678";
const QUIET_MODULES = 4;

const ZXING_OPTIONS: ReaderOptions = {
  formats: ["QRCode"],
  maxNumberOfSymbols: 1,
  tryHarder: true,
};

/** `BENCH_QR_ITERATIONS` is not a positive integer; `message` names the variable and the problem. */
export class BenchQrConfigError extends Data.TaggedError("BenchQrConfigError")<{
  readonly operation: "readIterations";
  readonly reason: "InvalidConfig";
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Reads the samples per case from `BENCH_QR_ITERATIONS`, 120 when unset. */
export const readIterations = Config.schema(
  Schema.Int.check(Schema.isGreaterThan(0)),
  "BENCH_QR_ITERATIONS",
).pipe(
  Config.withDefault(120),
  Effect.catchTag("ConfigError", (cause) =>
    Effect.fail(
      new BenchQrConfigError({
        operation: "readIterations",
        reason: "InvalidConfig",
        message: configErrorMessage(cause),
        cause,
      }),
    ),
  ),
);

type Frame = {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
  colorSpace: "srgb";
};

type FrameOptions = {
  width?: number;
  height?: number;
  modulePx?: number;
  angleDegrees?: number;
  xOffset?: number;
  yOffset?: number;
  dark?: number;
  light?: number;
  noise?: number;
};

type BenchmarkCase = {
  name: string;
  frame: Frame;
  expected: string | null;
};

type Decoder = (frame: Frame) => string | null | Promise<string | null>;

/** One decoder's timings on one benchmark case, in milliseconds. */
export type BenchmarkRow = {
  decoder: string;
  caseName: string;
  decoded: boolean;
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
};

function pixelIndex(width: number, x: number, y: number) {
  return (y * width + x) * 4;
}

function fillFrame(width: number, height: number, value: number): Frame {
  const data = new Uint8ClampedArray(width * height * 4);

  for (let index = 0; index < data.length; index += 4) {
    data[index] = value;
    data[index + 1] = value;
    data[index + 2] = value;
    data[index + 3] = 255;
  }

  return { data, width, height, colorSpace: "srgb" };
}

function qrSymbol(payload: string, modulePx: number, dark: number, light: number): Frame {
  const qr = QRCode.create(payload, { errorCorrectionLevel: "M" });
  const modules = qr.modules.size + QUIET_MODULES * 2;
  const size = modules * modulePx;
  const frame = fillFrame(size, size, light);

  for (let moduleY = 0; moduleY < qr.modules.size; moduleY += 1) {
    for (let moduleX = 0; moduleX < qr.modules.size; moduleX += 1) {
      if (!qr.modules.get(moduleX, moduleY)) continue;

      for (let dy = 0; dy < modulePx; dy += 1) {
        for (let dx = 0; dx < modulePx; dx += 1) {
          const x = (moduleX + QUIET_MODULES) * modulePx + dx;
          const y = (moduleY + QUIET_MODULES) * modulePx + dy;
          const index = pixelIndex(size, x, y);

          frame.data[index] = dark;
          frame.data[index + 1] = dark;
          frame.data[index + 2] = dark;
        }
      }
    }
  }

  return frame;
}

function addNoise(frame: Frame, amplitude: number) {
  let seed = 1_234_567;

  let noise = 0;

  for (const [index, value] of frame.data.entries()) {
    const channel = index % 4;

    if (channel === 0) {
      seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
      noise = (seed / 4_294_967_296 - 0.5) * 2 * amplitude;
    }

    if (channel < 3) frame.data[index] = value + noise;
  }
}

function renderQrFrame(payload: string, options: FrameOptions = {}): Frame {
  const width = options.width ?? 640;
  const height = options.height ?? 480;
  const modulePx = options.modulePx ?? 4;
  const angleDegrees = options.angleDegrees ?? 0;
  const xOffset = options.xOffset ?? 0;
  const yOffset = options.yOffset ?? 0;
  const dark = options.dark ?? 0;
  const light = options.light ?? 255;
  const frame = fillFrame(width, height, 180);
  const symbol = qrSymbol(payload, modulePx, dark, light);
  const radians = (angleDegrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const half = symbol.width / 2;
  const centerX = width / 2 + xOffset;
  const centerY = height / 2 + yOffset;
  const radius = Math.ceil(half * (Math.abs(cos) + Math.abs(sin)));

  for (let y = Math.floor(centerY - radius); y < centerY + radius; y += 1) {
    if (y < 0 || y >= height) continue;

    for (let x = Math.floor(centerX - radius); x < centerX + radius; x += 1) {
      if (x < 0 || x >= width) continue;

      const dx = x - centerX;
      const dy = y - centerY;
      const sourceX = Math.floor(cos * dx + sin * dy + half);
      const sourceY = Math.floor(-sin * dx + cos * dy + half);

      if (sourceX < 0 || sourceY < 0 || sourceX >= symbol.width || sourceY >= symbol.height)
        continue;

      const sourceIndex = pixelIndex(symbol.width, sourceX, sourceY);
      const targetIndex = pixelIndex(width, x, y);

      frame.data.set(symbol.data.subarray(sourceIndex, sourceIndex + 4), targetIndex);
    }
  }

  if (options.noise) addNoise(frame, options.noise);

  return frame;
}

function benchmarkCases(): BenchmarkCase[] {
  return [
    {
      name: "centered 640×480",
      frame: renderQrFrame(PAYLOAD),
      expected: PAYLOAD,
    },
    {
      name: "small symbol",
      frame: renderQrFrame(PAYLOAD, { modulePx: 2 }),
      expected: PAYLOAD,
    },
    {
      name: "off-center 8°",
      frame: renderQrFrame(PAYLOAD, { angleDegrees: 8, xOffset: 90, yOffset: -50 }),
      expected: PAYLOAD,
    },
    {
      name: "27° low contrast noise",
      frame: renderQrFrame(PAYLOAD, {
        angleDegrees: 27,
        xOffset: -70,
        yOffset: 45,
        dark: 45,
        light: 205,
        noise: 5,
      }),
      expected: PAYLOAD,
    },
    {
      name: "large 800×600",
      frame: renderQrFrame(PAYLOAD, { width: 800, height: 600, modulePx: 5 }),
      expected: PAYLOAD,
    },
    {
      name: "blank frame",
      frame: fillFrame(640, 480, 180),
      expected: null,
    },
  ];
}

function decodeWithJsqr(frame: Frame) {
  return (
    jsQR(frame.data, frame.width, frame.height, { inversionAttempts: "dontInvert" })?.data ?? null
  );
}

async function decodeWithZxing(frame: Frame) {
  const [code] = await readBarcodes(frame, ZXING_OPTIONS);

  return code?.text ?? null;
}

function percentile(sorted: number[], fraction: number) {
  return (
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ??
    shouldNeverHappen("Expected at least one timing sample")
  );
}

async function measure(decoder: Decoder, frame: Frame, iterations: number) {
  const warmUps = Math.min(12, iterations);

  for (let iteration = 0; iteration < warmUps; iteration += 1) await decoder(frame);

  const samples: number[] = [];

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const startedAt = performance.now();
    await decoder(frame);
    samples.push(performance.now() - startedAt);
  }

  samples.sort((left, right) => left - right);

  return {
    meanMs: samples.reduce((total, sample) => total + sample, 0) / samples.length,
    p50Ms: percentile(samples, 0.5),
    p95Ms: percentile(samples, 0.95),
  };
}

function formatMs(value: number) {
  return value.toFixed(2);
}

function tableLines(rows: readonly BenchmarkRow[]) {
  return [
    "| decoder | case | decoded | mean ms | p50 ms | p95 ms |",
    "| --- | --- | --- | ---: | ---: | ---: |",
    ...rows.map(
      (row) =>
        `| ${row.decoder} | ${row.caseName} | ${row.decoded ? "yes" : "no"} | ${formatMs(row.meanMs)} | ${formatMs(row.p50Ms)} | ${formatMs(row.p95Ms)} |`,
    ),
  ];
}

function summaryLines(rows: readonly BenchmarkRow[]) {
  return [
    "| decoder | positive cases decoded | positive mean ms | blank mean ms |",
    "| --- | ---: | ---: | ---: |",
    ...[...new Set(rows.map((row) => row.decoder))].map((decoder) => {
      const decoderRows = rows.filter((row) => row.decoder === decoder);
      const positiveRows = decoderRows.filter((row) => row.caseName !== "blank frame");
      const blankRow = decoderRows.find((row) => row.caseName === "blank frame");

      const positiveMean =
        positiveRows.reduce((total, row) => total + row.meanMs, 0) / positiveRows.length;

      return `| ${decoder} | ${positiveRows.filter((row) => row.decoded).length}/${positiveRows.length} | ${formatMs(positiveMean)} | ${formatMs(blankRow?.meanMs ?? 0)} |`;
    }),
  ];
}

/** Formats benchmark rows as the Markdown report the script prints: one row per decoder and case, a blank line, then one summary row per decoder. */
export function formatBenchmarkReport(rows: readonly BenchmarkRow[]): string {
  return [...tableLines(rows), "", ...summaryLines(rows)].join("\n");
}

const prepareZxing = Effect.fn("prepareZxing")(function* () {
  const fs = yield* FileSystem.FileSystem;

  const wasmBytes = yield* fs
    .readFile(path.join(ROOT, "node_modules/zxing-wasm/dist/reader/zxing_reader.wasm"))
    .pipe(Effect.catchTag("PlatformError", dieWithErrno));

  const wasmBinary = Uint8Array.from(wasmBytes).buffer;

  yield* Effect.promise(() =>
    prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true }),
  );
});

/** Times one decoder on one frame. The timed calls stay plain promises, so the Effect runtime adds nothing to them. */
async function benchmarkRow(
  decoderName: string,
  decoder: Decoder,
  { name, frame, expected }: BenchmarkCase,
  iterations: number,
): Promise<BenchmarkRow> {
  const decoded = (await decoder(frame)) === expected;
  const timing = await measure(decoder, frame, iterations);

  return { decoder: decoderName, caseName: name, decoded, ...timing };
}

/** Loads ZXing, then times both decoders on every benchmark case with `iterations` samples each. */
export const runQrDecoderBenchmark = Effect.fn("runQrDecoderBenchmark")(function* (
  iterations: number,
) {
  yield* prepareZxing();

  const cases = benchmarkCases();

  const decoders: [string, Decoder][] = [
    ["jsQR (before)", decodeWithJsqr],
    ["ZXing WASM (after)", decodeWithZxing],
  ];

  const rows: BenchmarkRow[] = [];

  for (const [decoderName, decoder] of decoders) {
    for (const benchmarkCase of cases) {
      rows.push(
        yield* Effect.promise(() => benchmarkRow(decoderName, decoder, benchmarkCase, iterations)),
      );
    }
  }

  return rows;
});

const benchQrDecoder = Command.make(
  "bench-qr-decoder",
  {},
  Effect.fn(function* () {
    const rows = yield* runQrDecoderBenchmark(yield* readIterations);

    yield* Console.log(formatBenchmarkReport(rows));
  }),
).pipe(
  Command.withDescription(
    "Compare how fast jsQR and ZXing decode ticket QR codes. BENCH_QR_ITERATIONS sets the samples per case.",
  ),
);

if (import.meta.main) {
  runScript(
    runCommandLine(benchQrDecoder).pipe(Effect.catchTags({ BenchQrConfigError: exitWith(1) })),
  );
}
