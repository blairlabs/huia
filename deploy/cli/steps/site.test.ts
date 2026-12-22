import path from "node:path";
import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { fileExists, readFile } from "../files-test-helper.ts";
import { bunConnectionRefused } from "../http-test-helper.ts";
import {
  SETTINGS,
  UNREADABLE_SETTINGS,
  UNSAVEABLE_SETTINGS,
  failureOf,
  failureScenarios,
  root,
  runStep,
} from "./step-test-helper.ts";

const { siteStep } = await import("./site.ts");

const CADDY = "\nevents.example.org\n";

const TUNNEL = "j\nevents.example.org\ncf-token\n";

test("a domain sets up Caddy for it and saves the address", async () => {
  const { outcome } = await runStep(siteStep, { input: CADDY });

  expect(Result.isSuccess(outcome)).toBe(true);
  expect(await readFile(path.join(root, "caddy", ".env"))).toBe("HUIA_DOMAIN=events.example.org\n");
  expect(await fileExists(path.join(root, "caddy", "Caddyfile"))).toBe(true);
  expect(await readFile(path.join(root, ".env"))).toBe(
    "HUIA_SITE=caddy\nHUIA_APP_URL=https://events.example.org\n",
  );
});

test("moving to a tunnel saves its token, removes Caddy and says the site is offline", async () => {
  const { outcome, stdout } = await runStep(siteStep, {
    input: TUNNEL,
    files: {
      ".env": "HUIA_SITE=caddy\nHUIA_APP_URL=https://events.example.org\n",
      "caddy/compose.yaml": "",
    },
  });

  expect(Result.isSuccess(outcome)).toBe(true);
  expect(await readFile(path.join(root, "cloudflared", ".env"))).toBe(
    "TUNNEL_TOKEN=test-tunnel-token\n",
  );
  expect(await fileExists(path.join(root, "caddy"))).toBe(false);
  expect(stdout).toContain("The site is offline until you run: sudo huia setup start");
});

test("a new address names the steps to run again", async () => {
  const { stdout } = await runStep(siteStep, {
    input: "\nhttps://Tickets.example.org/path\n",
    files: { ".env": SETTINGS },
  });

  expect(stdout).toContain("The address changed from https://events.example.org.");
  expect(await readFile(path.join(root, ".env"))).toContain(
    "HUIA_APP_URL=https://tickets.example.org",
  );
});

test("an answer that is not a hostname is asked for again", async () => {
  const blank = await runStep(siteStep, { input: "\n\n" });
  const invalid = await runStep(siteStep, { input: "\nmy server\n" });

  expect(blank.terminal).toContain("This one is required.");
  expect(invalid.terminal).toContain("my server is not a hostname.");
});

test("a token Cloudflare rejects is asked for again with the reason", async () => {
  const { outcome, stdout } = await runStep(siteStep, {
    input: TUNNEL,
    http: () =>
      Response.json({ success: false, errors: [{ message: "Invalid API Token" }], result: null }),
  });

  expect(stdout).toContain("Invalid API Token");
  expect(Result.isFailure(outcome) && outcome.failure._tag).toBe("QuitError");
});

const oldTunnel = { "cloudflared/compose.yaml": "" };

test.each(
  failureScenarios(siteStep, {
    CloudflareError: {
      input: TUNNEL,
      http: () => Response.json({ success: true, result: "not a list" }),
    },
    CommandFailedError: { input: CADDY, files: oldTunnel, commands: () => ({ code: 1 }) },
    CommandSpawnError: { input: CADDY, files: oldTunnel, commands: "missing" },
    DotenvValueError: { input: CADDY, files: { ".env": UNSAVEABLE_SETTINGS } },
    FileAccessError: { input: CADDY, files: UNREADABLE_SETTINGS },
    HttpRequestError: { input: TUNNEL, http: () => new Response("<html>ok</html>") },
    QuitError: {},
    RetryDeclinedError: {
      input: `${TUNNEL}n\n`,
      http: () => {
        throw bunConnectionRefused();
      },
    },
  }),
)("%s ends the step", async (tag, scenario) => {
  expect(await failureOf(siteStep, scenario)).toBe(tag);
});
