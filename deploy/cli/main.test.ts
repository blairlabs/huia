import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test } from "vite-plus/test";
import { z } from "zod";
import type { JsonValue } from "../../shared/json.ts";

const MAIN = path.join(import.meta.dirname, "main.ts");

function huia(...args: string[]) {
  return spawnSync(process.execPath, [MAIN, ...args], {
    encoding: "utf8",
    env: { ...process.env, HUIA_ROOT: mkdtempSync(path.join(tmpdir(), "huia-main-")) },
    input: "",
  });
}

test("an unknown setup step prints the usage and exits with status 1", () => {
  const result = huia("setup", "bogus");

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Unknown step bogus.");
  expect(result.stderr).toContain("Usage: huia <command>");
});

test("a step that needs a missing setting names it and exits with status 1", () => {
  const result = huia("setup", "admin");

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("CONVEX_URL is missing from");
  expect(result.stderr).toContain("Run huia setup.");
});

test("an unknown command prints the usage and exits with status 1", () => {
  const result = huia("bogus");

  expect(result.status).toBe(1);
  expect(result.stdout).toContain("Usage: huia <command>");
});

test("input that ends during a prompt prints the message and exits with status 1", () => {
  const result = huia("setup", "site");

  expect(result.status).toBe(1);
  expect(result.stderr).toContain(
    "\nInput ended before setup finished. Run the command again to continue.",
  );
});

test("input that ends at a secret prompt starts the message on the next line, with no blank line", () => {
  const root = mkdtempSync(path.join(tmpdir(), "huia-main-"));

  const result = spawnSync("sh", ["-c", 'exec "$0" "$1" setup site 2>&1', process.execPath, MAIN], {
    encoding: "utf8",
    env: { ...process.env, HUIA_ROOT: root },
    input: "2\nevents.example.org\n",
  });

  expect(result.status).toBe(1);
  expect(result.stdout).toContain(
    "Cloudflare API token: \nInput ended before setup finished. Run the command again to continue.",
  );
});

test("version without a recorded release says how to recover and exits with status 1", () => {
  const result = huia("version");

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("No release is recorded in");
  expect(result.stderr).toContain("Run the Huia installer again.");
});

const servers: Server[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

async function convexAnswering(
  answers: readonly JsonValue[],
): Promise<{ url: string; calls: () => number }> {
  let calls = 0;

  const server = createServer((_request, response) => {
    const answer = answers[Math.min(calls, answers.length - 1)];

    calls += 1;
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(answer));
  });

  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  return {
    url: `http://127.0.0.1:${z.object({ port: z.number() }).parse(server.address()).port}`,
    calls: () => calls,
  };
}

async function setupAdmin(url: string, input: string) {
  const root = mkdtempSync(path.join(tmpdir(), "huia-main-"));
  mkdirSync(root, { recursive: true });
  writeFileSync(path.join(root, ".env"), `CONVEX_URL=${url}\nCONVEX_DEPLOY_KEY=prod:key\n`);

  const child = spawn(process.execPath, [MAIN, "setup", "admin"], {
    env: { ...process.env, HUIA_ROOT: root },
  });

  let stdout = "";
  let stderr = "";

  child.stdout.on("data", (chunk: Buffer) => {
    stdout += chunk.toString();
  });
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  child.stdin.end(input);

  const status = await new Promise<number | null>((resolve) => {
    child.on("close", resolve);
  });

  return { status, stdout, stderr };
}

const ADMIN_ANSWERS = "Ann\nann@example.org\ncorrect-horse-battery\ncorrect-horse-battery\n";

test("an Admin that Convex rejects with a message is asked for again until it is accepted", async () => {
  const convex = await convexAnswering([
    { status: "error", errorMessage: "Server Error", errorData: "That email is already an Admin." },
    { status: "success" },
  ]);

  const result = await setupAdmin(convex.url, ADMIN_ANSWERS + ADMIN_ANSWERS);

  expect(result.status).toBe(0);
  expect(result.stdout).toContain("That email is already an Admin.");
  expect(result.stdout).toContain("ann@example.org is an admin.");
  expect(convex.calls()).toBe(2);
});

test("declining a retry after a network failure ends the step without repeating the message", async () => {
  const convex = await convexAnswering([{ status: "success" }]);
  const [server] = servers.splice(0);
  await new Promise((resolve) => {
    server?.close(resolve);
  });

  const result = await setupAdmin(convex.url, `${ADMIN_ANSWERS}n\n`);

  expect(result.status).toBe(1);
  expect(result.stdout.split("Could not reach 127.0.0.1")).toHaveLength(2);
  expect(result.stderr).toContain("Stopped without trying");
  expect(result.stderr).not.toContain("Could not reach");
});

test("a Convex failure with no user message ends the step instead of asking again", async () => {
  const convex = await convexAnswering([
    { status: "error", errorMessage: "Uncaught TypeError in createAdmin", errorData: null },
  ]);

  const result = await setupAdmin(convex.url, ADMIN_ANSWERS + ADMIN_ANSWERS);

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Uncaught TypeError in createAdmin");
  expect(convex.calls()).toBe(1);
});

function huiaWithSettings(settings: string, input: string, ...args: string[]) {
  const root = mkdtempSync(path.join(tmpdir(), "huia-main-"));
  writeFileSync(path.join(root, ".env"), settings);
  writeFileSync(path.join(root, "release"), "v1.0.0\n");

  return spawnSync(process.execPath, [MAIN, ...args], {
    encoding: "utf8",
    env: { ...process.env, HUIA_ROOT: root },
    input,
  });
}

test("a saved address that is not a URL stops setup start before it writes anything", () => {
  const result = huiaWithSettings(
    [
      "HUIA_APP_URL='not a url'",
      "HUIA_SITE=caddy",
      "CONVEX_URL=https://x.convex.cloud",
      "CONVEX_SITE_URL=https://x.convex.site",
      "AUTH_PROXY_SECRET=secret",
    ].join("\n"),
    "",
    "setup",
    "start",
  );

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("HUIA_APP_URL not a url is not a URL.");
  expect(result.stderr).toContain("Run huia setup site");
});

test("an issuer typed with credentials is asked for again instead of ending setup", () => {
  const result = huiaWithSettings(
    "HUIA_APP_URL=https://events.example.org\n",
    "y\nhttps://user:pw@sso.example.org/\n",
    "setup",
    "sign-in",
  );

  expect(result.stdout).toContain("Enter the full issuer URL, starting with https://");
  expect(result.stderr).toContain("Input ended before setup finished");
  expect(result.stderr).not.toContain("could not be built");
});

test("sign-in keeps asking for the issuer with the same messages until it loads", () => {
  const result = huiaWithSettings(
    "HUIA_APP_URL=https://events.example.org\n",
    "y\nhttp://insecure.example.org\nhttps://127.0.0.1:1/\n",
    "setup",
    "sign-in",
  );

  expect(result.stdout).toContain("Enter the full issuer URL, starting with https://");
  expect(result.stdout).toContain(
    "Could not load https://127.0.0.1:1/.well-known/openid-configuration. Check the issuer URL.",
  );
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Input ended before setup finished");
});
