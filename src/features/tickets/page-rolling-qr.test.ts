import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import type { MockInstance } from "vite-plus/test";
import { serverLogLines } from "@/lib/server-log-test-helper";

vi.stubEnv("VITE_APP_URL", "https://huia.example");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const { startPageRollingQr } = await import("@/features/tickets/page-rolling-qr");

const QR = { payload: "events-ticket:v1:ticket:12345678", expiresAt: 30_000, serverTime: 18_000 };
const CHECKED_IN = { payload: null, expiresAt: null, serverTime: 0 };

const convexAnswers = (value: typeof QR | typeof CHECKED_IN) => () =>
  Promise.resolve(Response.json({ status: "success", value }));

const convexRefuses = () =>
  Promise.resolve(
    Response.json(
      { status: "error", errorMessage: "Ticket not found", errorData: "Ticket not found" },
      { status: 560 },
    ),
  );

let logged: MockInstance<typeof console.warn>;

beforeEach(() => {
  logged = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("a Ticket page being rendered gets the Ticket's first Rolling QR code, scannable for one rotation past its own", async () => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(convexAnswers(QR)));

  await expect(startPageRollingQr("s3cret")).resolves.toEqual({
    payload: QR.payload,
    scannableForMs: 42_000,
  });
});

test.for([
  { outcome: "Convex refuses the Ticket", answer: convexRefuses },
  { outcome: "the Ticket is already checked in", answer: convexAnswers(CHECKED_IN) },
])("the page has no code, and nothing is logged, when $outcome", async ({ answer }) => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(answer));

  await expect(startPageRollingQr("s3cret")).resolves.toBeUndefined();
  expect(logged).not.toHaveBeenCalled();
});

test("a failed request leaves the page without a code, with a log line that leaves out the Ticket link", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(() => Promise.reject(new TypeError("fetch failed"))),
  );

  await expect(startPageRollingQr("s3cret")).resolves.toBeUndefined();

  const lines = serverLogLines(logged);

  expect(lines).toEqual([
    expect.objectContaining({ route: "/t/$token", operation: "startPageRollingQr" }),
  ]);
  expect(JSON.stringify(lines)).not.toContain("s3cret");
});

test("the page stops waiting for its code after two seconds", async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(() => new Promise(() => {})),
  );

  const settled = vi.fn<(qr: Awaited<ReturnType<typeof startPageRollingQr>>) => void>();
  void startPageRollingQr("s3cret").then(settled);

  await vi.advanceTimersByTimeAsync(1999);
  expect(settled).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(1);
  expect(settled).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(serverLogLines(logged)).toEqual([
    expect.objectContaining({ errorNames: ["TimeoutError"] }),
  ]);
});

test("an answer the page cannot read leaves it without a code instead of breaking it", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ status: "success", value: null }))),
  );

  await expect(startPageRollingQr("s3cret")).resolves.toBeUndefined();
  expect(serverLogLines(logged)).toHaveLength(1);
});
