import zxingReaderWasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";
import type { ReaderOptions } from "zxing-wasm/reader";

/** Fit a camera frame within 1280 pixels on its longest side, preserving its aspect ratio. */
export function scanSizeFor(width: number, height: number) {
  if (!width || !height) return null;

  const scale = Math.min(1, 1280 / Math.max(width, height));

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Number of consecutive decode failures before a decoder reports a fatal failure. */
export const MAX_CONSECUTIVE_DECODE_FAILURES = 3;

/** Create a tracker that calls `onFailure` once after consecutive decode failures reach the threshold; any success resets the count. */
export function createDecodeFailureTracker(onFailure: () => void) {
  let failed = false;
  let consecutiveFailures = 0;

  return {
    reportSuccess() {
      consecutiveFailures = 0;
    },
    reportFailure() {
      consecutiveFailures += 1;

      if (consecutiveFailures >= MAX_CONSECUTIVE_DECODE_FAILURES && !failed) {
        failed = true;
        onFailure();
      }
    },
  };
}

/** ZXing reader options for decoding a single QR code with extra effort enabled. */
export const ZXING_READER_OPTIONS: ReaderOptions = {
  formats: ["QRCode"],
  maxNumberOfSymbols: 1,
  tryHarder: true,
};

/** Resolve the bundled zxing reader WASM file for `.wasm` requests, leaving other paths relative to `prefix`. */
export function locateZxingReaderWasm(path: string, prefix: string) {
  return path.endsWith(".wasm") ? zxingReaderWasmUrl : prefix + path;
}
