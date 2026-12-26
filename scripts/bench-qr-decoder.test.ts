import { NodeServices } from "@effect/platform-node";
import { layer } from "@effect/vitest";
import { ConfigProvider, Effect } from "effect";
import { expect, test } from "vite-plus/test";
import type { BenchmarkRow } from "./bench-qr-decoder.ts";
import {
  BenchQrConfigError,
  formatBenchmarkReport,
  readIterations,
  runQrDecoderBenchmark,
} from "./bench-qr-decoder.ts";

function row(decoder: string, caseName: string, decoded: boolean, meanMs: number): BenchmarkRow {
  return { decoder, caseName, decoded, meanMs, p50Ms: meanMs / 2, p95Ms: meanMs * 2 };
}

test("the report lists each decoder and case, then sums up the positive cases per decoder", () => {
  const report = formatBenchmarkReport([
    row("jsQR", "centered", true, 1),
    row("jsQR", "tilted", false, 3),
    row("jsQR", "blank frame", true, 0.5),
    row("ZXing", "centered", true, 2),
  ]);

  expect(report.split("\n")).toEqual([
    "| decoder | case | decoded | mean ms | p50 ms | p95 ms |",
    "| --- | --- | --- | ---: | ---: | ---: |",
    "| jsQR | centered | yes | 1.00 | 0.50 | 2.00 |",
    "| jsQR | tilted | no | 3.00 | 1.50 | 6.00 |",
    "| jsQR | blank frame | yes | 0.50 | 0.25 | 1.00 |",
    "| ZXing | centered | yes | 2.00 | 1.00 | 4.00 |",
    "",
    "| decoder | positive cases decoded | positive mean ms | blank mean ms |",
    "| --- | ---: | ---: | ---: |",
    "| jsQR | 1/2 | 2.00 | 0.50 |",
    "| ZXing | 1/1 | 2.00 | 0.00 |",
  ]);
});

function withIterations(value: string) {
  return Effect.provideService(
    ConfigProvider.ConfigProvider,
    ConfigProvider.fromEnv({ env: { BENCH_QR_ITERATIONS: value } }),
  );
}

layer(NodeServices.layer, { excludeTestServices: true })((it) => {
  it.effect("both decoders read every ticket code and nothing from the blank frame", () =>
    Effect.gen(function* () {
      const rows = yield* runQrDecoderBenchmark(yield* readIterations.pipe(withIterations("1")));

      const timings = formatBenchmarkReport(rows)
        .replaceAll(/\d+\.\d{2}/g, "N")
        .split("\n");

      expect(timings.filter((line) => line.includes("| yes |"))).toHaveLength(12);
      expect(timings).toContain("| jsQR (before) | 5/5 | N | N |");
      expect(timings).toContain("| ZXing WASM (after) | 5/5 | N | N |");
    }),
  );

  it.effect("a sample count of 0 stops the benchmark and names the variable", () =>
    Effect.gen(function* () {
      const failure = yield* readIterations.pipe(withIterations("0"), Effect.flip);

      expect(failure).toBeInstanceOf(BenchQrConfigError);
      expect(failure.message).toContain(
        'Expected a value greater than 0\n  at ["BENCH_QR_ITERATIONS"]',
      );
      expect(failure.message).not.toContain("    at ");
    }),
  );
});
