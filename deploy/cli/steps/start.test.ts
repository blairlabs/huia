import path from "node:path";
import { Effect, Layer, Result } from "effect";
import { Dns, NetAddress } from "effect/net";
import { expect, test } from "vite-plus/test";
import { readFile } from "../files-test-helper.ts";
import { bunConnectionRefused } from "../http-test-helper.ts";
import {
  SETTINGS,
  UNREADABLE_SETTINGS,
  failureOf,
  failureScenarios,
  root,
  runStep,
} from "./step-test-helper.ts";

const { startStep } = await import("./start.ts");

const tunnel = { ".env": SETTINGS, release: "v1.0.0\n" };

const caddy = {
  ...tunnel,
  ".env": SETTINGS.replace("HUIA_SITE=cloudflared", "HUIA_SITE=caddy"),
};

const healthy = () => new Response(null, { status: 200 });

/** Answers the public IP lookup with 203.0.113.5 and every other request as healthy. */
const atPublicIp = ({ url }: Request) =>
  url.startsWith("https://api.ipify.org") ? new Response("203.0.113.5") : healthy();

function pointingAt(address: string) {
  return Dns.layerStatic({
    records: {
      "events.example.org": [
        Dns.makeRecordUnsafe("A", {
          address: Result.getOrThrow(NetAddress.ipv4FromString(address)),
        }),
      ],
    },
  });
}

test("start pins the release for the service and starts it before the tunnel", async () => {
  const started: string[] = [];

  const { outcome, stdout } = await runStep(startStep, {
    files: tunnel,
    http: healthy,
    commands: ({ args }) => {
      if (args.includes("up")) started.push(path.basename(args[2] ?? ""));

      return {};
    },
  });

  expect(Result.isSuccess(outcome)).toBe(true);
  expect(started).toEqual(["huia", "cloudflared"]);
  expect(await readFile(path.join(root, "huia", ".env"))).toContain("HUIA_TAG=v1.0.0");
  expect(stdout).toContain("Huia is live at https://events.example.org.");
});

test("start asks for the site's health every five seconds until it answers", async () => {
  let attempts = 0;

  const { outcome, seconds, sent } = await runStep(startStep, {
    files: tunnel,
    http: () => {
      attempts += 1;

      if (attempts === 1) throw bunConnectionRefused();

      return new Response(null, { status: attempts === 2 ? 502 : 200 });
    },
  });

  expect(Result.isSuccess(outcome)).toBe(true);
  expect(sent).toEqual(Array.from({ length: 3 }, () => "GET https://events.example.org/health"));
  expect(seconds).toBeGreaterThanOrEqual(10);
  expect(seconds).toBeLessThan(20);
});

test("with Caddy, a record that points at this machine starts Huia without asking", async () => {
  const { outcome, terminal } = await runStep(startStep, {
    files: caddy,
    http: atPublicIp,
    dns: pointingAt("203.0.113.5"),
  });

  expect(Result.isSuccess(outcome)).toBe(true);
  expect(terminal).toBe("");
});

test("with Caddy, a missing or wrong record is shown until it is right or the user continues", async () => {
  const missing = await runStep(startStep, {
    input: "\ncontinue\n",
    files: caddy,
    http: atPublicIp,
  });

  const wrong = await runStep(startStep, {
    input: "continue\n",
    files: caddy,
    http: atPublicIp,
    dns: pointingAt("198.51.100.7"),
  });

  expect(Result.isSuccess(missing.outcome)).toBe(true);
  expect(missing.stdout.split("events.example.org resolves to nothing")).toHaveLength(3);
  expect(wrong.stdout).toContain("events.example.org resolves to 198.51.100.7");
  expect(wrong.stdout).toContain("address is 203.0.113.5.");
});

const timeOut = (hostname: string) =>
  Effect.fail(new Dns.DnsError({ reason: "Timeout", method: "resolve", hostname }));

test("a resolver that fails is reported instead of looking like no address", async () => {
  const { outcome, stdout } = await runStep(startStep, {
    input: "continue\n",
    files: caddy,
    http: atPublicIp,
    dns: Layer.succeed(Dns.Dns, Dns.make({ lookup: timeOut, resolve: timeOut })),
  });

  expect(Result.isSuccess(outcome)).toBe(true);
  expect(stdout).toContain("Could not look up events.example.org (Timeout).");
  expect(stdout).not.toContain("resolves to");
});

test("a site that never answers is given five minutes, then the failure points at the logs", async () => {
  const { outcome, seconds } = await runStep(startStep, {
    files: tunnel,
    http: () => new Response(null, { status: 502 }),
  });

  expect(seconds).toBeGreaterThanOrEqual(300);
  expect(seconds).toBeLessThan(310);
  expect(Result.isFailure(outcome) && outcome.failure.message).toContain(
    "Run sudo huia logs --no-follow to see why, then run sudo huia setup start again.",
  );
});

test.each(
  failureScenarios(startStep, {
    CommandFailedError: { files: tunnel, commands: () => ({ code: 1 }) },
    CommandSpawnError: { files: tunnel, commands: "missing" },
    DotenvValueError: { files: { ...tunnel, "huia/.env": `NOTE=it's "here"` } },
    FileAccessError: { files: UNREADABLE_SETTINGS },
    QuitError: { files: caddy },
    ReleaseError: { files: { ".env": SETTINGS } },
    SettingInvalidError: {
      files: { ".env": SETTINGS.replace("HUIA_SITE=cloudflared", "HUIA_SITE=nginx") },
    },
    SettingMissingError: {},
    StartupTimeoutError: { files: tunnel },
  }),
)("%s ends the step", async (tag, scenario) => {
  expect(await failureOf(startStep, scenario)).toBe(tag);
});
