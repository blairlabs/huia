import { spawnSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "vite-plus/test";

test("both decoders read every ticket code and nothing from the blank frame", () => {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [path.join(import.meta.dirname, "bench-qr-decoder.ts")],
    { encoding: "utf8", env: { ...process.env, BENCH_QR_ITERATIONS: "1" } },
  );

  const timings = stdout.replaceAll(/\d+\.\d{2}/g, "N").split("\n");

  expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
  expect(timings.filter((line) => line.includes("| yes |"))).toHaveLength(12);
  expect(timings).toContain("| jsQR (before) | 5/5 | N | N |");
  expect(timings).toContain("| ZXing WASM (after) | 5/5 | N | N |");
});
