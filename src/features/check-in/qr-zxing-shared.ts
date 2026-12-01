import zxingReaderWasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";
import type { ReaderOptions } from "zxing-wasm/reader";

export const MAX_CONSECUTIVE_DECODE_FAILURES = 3;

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

export const ZXING_READER_OPTIONS: ReaderOptions = {
  formats: ["QRCode"],
  maxNumberOfSymbols: 1,
  tryHarder: true,
};

export function locateZxingReaderWasm(path: string, prefix: string) {
  return path.endsWith(".wasm") ? zxingReaderWasmUrl : prefix + path;
}
