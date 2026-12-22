import { spawnSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "vite-plus/test";

function benchmark(iterations: string) {
  return spawnSync(process.execPath, [path.join(import.meta.dirname, "bench-qr-decoder.ts")], {
    encoding: "utf8",
    env: { ...process.env, BENCH_QR_ITERATIONS: iterations },
  });
}

test("both decoders read every ticket code and nothing from the blank frame", () => {
  const { status, stdout, stderr } = benchmark("1");

  const timings = stdout.replaceAll(/\d+\.\d{2}/g, "N").split("\n");

  expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
  expect(timings.filter((line) => line.includes("| yes |"))).toHaveLength(12);
  expect(timings).toContain("| jsQR (before) | 5/5 | N | N |");
  expect(timings).toContain("| ZXing WASM (after) | 5/5 | N | N |");
});

test.each([
  ["many", "Expected a string representing a finite number"],
  ["0", "Expected a value greater than 0"],
])("a sample count of %s stops the benchmark and names the variable", (iterations, accepted) => {
  const { status, stdout, stderr } = benchmark(iterations);

  expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
  expect(stderr).toContain(`${accepted}\n  at ["BENCH_QR_ITERATIONS"]`);
  expect(stderr).not.toContain("    at ");
});
