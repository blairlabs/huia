/// <reference types="node" />
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export type EnvChanges = Readonly<Partial<Record<string, string>>>;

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

export function formatDotenvValue(value: string): string {
  if (/[\n\r]/.test(value)) throw new Error("Values in .env files cannot contain newlines");

  if (/^[\w@%+=:,./-]*$/.test(value)) return value;

  if (!value.includes("'")) return `'${value}'`;

  if (!/["$\\`]/.test(value)) return `"${value}"`;

  throw new Error(
    "A value with a single quote and also a double quote, $, \\ or ` cannot be saved.",
  );
}

export function readDotenv(file: string): Map<string, string> {
  return existsSync(file) ? parseDotenv(readFileSync(file, "utf8")) : new Map<string, string>();
}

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
