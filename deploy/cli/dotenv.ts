/// <reference types="node" />
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Partial map of environment variable names to values, where `undefined` removes or skips the entry. */
export type EnvChanges = Readonly<Partial<Record<string, string>>>;

/** Parses `KEY=VALUE` lines with uppercase names into a map, unwrapping matching single or double quotes. */
export function parseDotenv(text: string): Map<string, string> {
  const values = new Map<string, string>();

  for (const line of text.split("\n")) {
    const match = /^([A-Z][A-Z\d_]*)=(.*)$/.exec(line.trim());

    if (!match) continue;

    const raw = match[2];
    const quoted = /^'(.*)'$/.exec(raw) ?? /^"(.*)"$/.exec(raw);
    values.set(match[1], quoted ? quoted[1] : raw);
  }

  return values;
}

/** Formats a `.env` value with minimal quoting, rejecting newlines or a single quote combined with `"`, `$`, `\` or `` ` ``. */
export function formatDotenvValue(value: string): string {
  if (/[\n\r]/.test(value)) throw new Error("Values in .env files cannot contain newlines");

  if (/^[\w@%+=:,./-]*$/.test(value)) return value;

  if (!value.includes("'")) return `'${value}'`;

  if (!/["$\\`]/.test(value)) return `"${value}"`;

  throw new Error(
    "A value with a single quote and also a double quote, $, \\ or ` cannot be saved.",
  );
}

/** Reads and parses a `.env` file, returning an empty map when `file` does not exist. */
export function readDotenv(file: string): Map<string, string> {
  return existsSync(file) ? parseDotenv(readFileSync(file, "utf8")) : new Map<string, string>();
}

/** Merges `changes` into `file` (`undefined` deletes a key), creating parent directories (`0o700`) and writing `file` (`0o600`). */
export function updateDotenv(file: string, changes: EnvChanges): void {
  const next = readDotenv(file);

  for (const [name, value] of Object.entries(changes)) {
    if (value === undefined) next.delete(name);
    else next.set(name, value);
  }

  const lines = [...next].map(([name, value]) => `${name}=${formatDotenvValue(value)}`);

  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${lines.join("\n")}\n`, { mode: 0o600 });
}
