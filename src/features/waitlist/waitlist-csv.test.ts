import { Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  buildWaitlistCsv,
  parseWaitlistCsv,
  waitlistCsvFilename,
  WaitlistCsvColumnsMissing,
  type WaitlistCsvEntry,
} from "@/features/waitlist/waitlist-csv";
import { shouldNeverHappen } from "@/shared/defects";

const TIME_ZONE = "Pacific/Auckland";

const ENTRY: WaitlistCsvEntry = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  _creationTime: Date.UTC(2026, 0, 2, 3, 4, 5),
  notifiedAt: Date.UTC(2026, 0, 3, 4, 5, 6),
};

describe("buildWaitlistCsv", () => {
  it("writes the waitlist columns in order", () => {
    expect(buildWaitlistCsv([ENTRY], TIME_ZONE)).toBe(
      "Name,Email,Joined at (Pacific/Auckland),Notified at (Pacific/Auckland),Notification error\r\n" +
        "Ada Lovelace,ada@example.com,2026-01-02 16:04,2026-01-03 17:05,",
    );
  });

  it("records the notification error and leaves absent dates blank", () => {
    expect(
      buildWaitlistCsv(
        [{ ...ENTRY, notifiedAt: undefined, notificationError: "Bounced" }],
        TIME_ZONE,
      ),
    ).toBe(
      "Name,Email,Joined at (Pacific/Auckland),Notified at (Pacific/Auckland),Notification error\r\n" +
        "Ada Lovelace,ada@example.com,2026-01-02 16:04,,Bounced",
    );
  });

  it("leaves the header off for a later chunk", () => {
    expect(buildWaitlistCsv([ENTRY], TIME_ZONE, { includeHeader: false })).toBe(
      "Ada Lovelace,ada@example.com,2026-01-02 16:04,2026-01-03 17:05,",
    );
  });
});

describe("waitlistCsvFilename", () => {
  it("names the file after the slug", () => {
    expect(waitlistCsvFilename("Spring Meetup")).toBe("spring-meetup-waitlist.csv");
  });
});

function csvFile(text: string, name = "waitlist.csv") {
  return new File([text], name, { type: "text/csv" });
}

function failureOf<A, E>(result: Result.Result<A, E>) {
  return Result.match(result, {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (failure) => failure,
  });
}

class TestFileReader {
  result: string | null = null;
  error: Error | null = null;
  onload: ((event: { target: TestFileReader }) => void) | null = null;
  onerror: (() => void) | null = null;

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

describe("parseWaitlistCsv", () => {
  beforeEach(() => {
    vi.stubGlobal("FileReader", TestFileReader);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns non-blank rows with their CSV row numbers", async () => {
    const result = await parseWaitlistCsv(
      csvFile("Full Name,Email Address\nAda,ada@example.com\n, \n"),
    );

    expect(result).toEqual(
      Result.succeed({
        filename: "waitlist.csv",
        rows: [{ rowNumber: 2, name: "Ada", email: "ada@example.com" }],
      }),
    );
  });

  it("fails with WaitlistCsvColumnsMissing when Name or Email columns are absent", async () => {
    const failure = failureOf(await parseWaitlistCsv(csvFile("Phone,Other\n123,abc")));

    expect(failure).toBeInstanceOf(WaitlistCsvColumnsMissing);
    expect(failure._tag).toBe("WaitlistCsvColumnsMissing");
    expect(failure).toMatchObject({
      operation: "parseWaitlistCsv",
      reason: "MissingColumns",
      filename: "waitlist.csv",
      missingColumns: ["Name", "Email"],
      message: "CSV must include Name and Email columns",
    });
  });
});
