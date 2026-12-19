/** In-memory `FileReader` stand-in for tests that run `Papa.parse` on a `File` outside a browser; stub it with `vi.stubGlobal("FileReader", TestFileReader)`. */
export class TestFileReader {
  /** Text of the last successful read, or `null` before one completes. */
  result: string | null = null;
  /** Failure of the last read, or `null` when none failed. */
  error: Error | null = null;
  /** Handler PapaParse sets to receive the text of a completed read. */
  onload: ((event: { target: TestFileReader }) => void) | null = null;
  /** Handler PapaParse sets to learn a read failed; the failure is in `error`. */
  onerror: (() => void) | null = null;

  /** Reads `file` as text asynchronously, then calls `onload`, or sets `error` and calls `onerror`. */
  readAsText(file: Blob) {
    void file.text().then(
      (text) => {
        this.result = text;
        this.onload?.({ target: this });

        return null;
      },
      (cause: unknown) => {
        this.error = cause instanceof Error ? cause : new Error(String(cause));
        this.onerror?.();

        return null;
      },
    );
  }
}
