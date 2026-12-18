/// <reference types="node" />
import { createInterface, type Interface } from "node:readline/promises";
import { Writable } from "node:stream";

let muted = false;

const output = new Writable({
  write(chunk: Buffer | string, _encoding, callback) {
    if (!muted) process.stdout.write(chunk);
    callback();
  },
});

let reader: Interface | undefined;
const pendingLines: string[] = [];
let waiting: ((line: string) => void) | undefined;
let ended = false;

function inputEnded(): never {
  console.error("\nInput ended before setup finished. Run the command again to continue.");
  process.exit(1);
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

    if (resolve) resolve(line);
    else pendingLines.push(line);
  });

  created.on("close", () => {
    if (reader !== created) return;
    ended = true;

    if (waiting) inputEnded();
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

function readLine(prompt: string): Promise<string> {
  lineReader();
  output.write(prompt);

  const buffered = pendingLines.shift();

  if (buffered !== undefined) {
    output.write(`${muted ? "" : buffered}\n`);

    return Promise.resolve(buffered);
  }

  if (ended) inputEnded();

  return new Promise((resolve) => {
    waiting = resolve;
  });
}

/** Prompts with `question`, returning the trimmed answer or `fallback` (default `""`) on empty input. */
export async function ask(question: string, fallback = ""): Promise<string> {
  const suffix = fallback ? ` [${fallback}]` : "";
  const answer = (await readLine(`${question}${suffix}: `)).trim();

  return answer || fallback;
}

/** Prompts with `question` until a non-empty trimmed value or `fallback` is provided. */
export async function askRequired(question: string, fallback = ""): Promise<string> {
  for (;;) {
    const answer = await ask(question, fallback);

    if (answer) return answer;

    console.log("This one is required.");
  }
}

/** Prompts for yes/no confirmation, returning `fallback` on empty input or `true` for `"y..."`. */
export async function confirm(question: string, fallback: boolean): Promise<boolean> {
  const answer = (await ask(`${question} (${fallback ? "Y/n" : "y/N"})`)).toLowerCase();

  if (!answer) return fallback;

  return answer.startsWith("y");
}

/** Prompts for sensitive input with stdout echo suppressed and returns the trimmed value. */
export async function askSecret(question: string): Promise<string> {
  process.stdout.write(`${question}: `);
  muted = true;

  try {
    return (await readLine("")).trim();
  } finally {
    muted = false;
    process.stdout.write("\n");
  }
}

/** Pauses setup until the user presses Enter after displaying `message`. */
export async function waitForEnter(message: string): Promise<void> {
  await ask(`${message} Press Enter to continue`);
}
