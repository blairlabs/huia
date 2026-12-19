/// <reference types="node" />
import { createInterface } from "node:readline/promises";
import type { Interface } from "node:readline/promises";
import { Writable } from "node:stream";
import { Result } from "effect";
import { PromptInputEndedError } from "./errors.ts";

type Line = Result.Result<string, PromptInputEndedError>;

let muted = false;

const output = new Writable({
  write(chunk: Buffer | string, _encoding, callback) {
    if (!muted) process.stdout.write(chunk);
    callback();
  },
});

let reader: Interface | undefined;
const pendingLines: string[] = [];
let waiting: ((line: Line) => void) | undefined;
let ended = false;

function inputEnded(): Line {
  return Result.fail(
    new PromptInputEndedError({
      operation: "readLine",
      reason: "InputClosed",
      message: "Input ended before setup finished. Run the command again to continue.",
    }),
  );
}

function lineReader(): Interface {
  if (reader) return reader;

  const created = createInterface({
    input: process.stdin,
    output,
    prompt: "",
    terminal: process.stdin.isTTY,
  });

  created.on("line", (line) => {
    const resolve = waiting;
    waiting = undefined;

    if (resolve) resolve(Result.succeed(line));
    else pendingLines.push(line);
  });

  created.on("close", () => {
    if (reader !== created) return;
    ended = true;

    const resolve = waiting;
    waiting = undefined;
    resolve?.(inputEnded());
  });

  reader = created;

  return created;
}

/** Closes and clears the shared readline interface so child processes can read from stdin. */
export function closePrompts(): void {
  const current = reader;
  reader = undefined;
  current?.close();
}

function readLine(prompt: string): Promise<Line> {
  lineReader();
  output.write(prompt);

  const buffered = pendingLines.shift();

  if (buffered !== undefined) {
    output.write(`${muted ? "" : buffered}\n`);

    return Promise.resolve(Result.succeed(buffered));
  }

  if (ended) return Promise.resolve(inputEnded());

  return new Promise((resolve) => {
    waiting = resolve;
  });
}

/**
 * Prompts with `question`, returning the trimmed answer or `fallback` (default `""`) on empty input, or a failure when input ends.
 *
 * @returns The answer or `fallback`, or `PromptInputEndedError` when standard input closes before an answer.
 */
export async function ask(
  question: string,
  fallback = "",
): Promise<Result.Result<string, PromptInputEndedError>> {
  const suffix = fallback ? ` [${fallback}]` : "";

  return Result.map(
    await readLine(`${question}${suffix}: `),
    (answer) => answer.trim() || fallback,
  );
}

/**
 * Prompts with `question` until a non-empty trimmed value or `fallback` is provided, or a failure when input ends.
 *
 * @returns The first non-empty answer or `fallback`, or `PromptInputEndedError` when standard input closes before an answer.
 */
export async function askRequired(
  question: string,
  fallback = "",
): Promise<Result.Result<string, PromptInputEndedError>> {
  for (;;) {
    const answer = await ask(question, fallback);

    if (Result.isFailure(answer) || answer.success) return answer;

    console.log("This one is required.");
  }
}

/**
 * Prompts for yes/no confirmation, returning `fallback` on empty input or `true` for `"y..."`, or a failure when input ends.
 *
 * @returns The confirmation, or `PromptInputEndedError` when standard input closes before an answer.
 */
export async function confirm(
  question: string,
  fallback: boolean,
): Promise<Result.Result<boolean, PromptInputEndedError>> {
  const answer = await ask(`${question} (${fallback ? "Y/n" : "y/N"})`);

  return Result.map(answer, (text) => (text ? text.toLowerCase().startsWith("y") : fallback));
}

/**
 * Prompts for sensitive input with stdout echo suppressed and returns the trimmed value, or a failure when input ends.
 *
 * @returns The trimmed secret, or `PromptInputEndedError` when standard input closes before an answer.
 */
export async function askSecret(
  question: string,
): Promise<Result.Result<string, PromptInputEndedError>> {
  process.stdout.write(`${question}: `);
  muted = true;

  try {
    const answer = await readLine("");

    if (Result.isSuccess(answer)) process.stdout.write("\n");

    return Result.map(answer, (text) => text.trim());
  } finally {
    muted = false;
  }
}

/**
 * Pauses setup until the user presses Enter after displaying `message`, or fails when input ends.
 *
 * @returns Nothing on success, or `PromptInputEndedError` when standard input closes before Enter.
 */
export async function waitForEnter(
  message: string,
): Promise<Result.Result<void, PromptInputEndedError>> {
  return Result.map(await ask(`${message} Press Enter to continue`), () => undefined);
}
