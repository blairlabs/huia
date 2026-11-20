/// <reference types="node" />
import { createInterface } from "node:readline/promises";

const CTRL_C = "\u0003";
const BACKSPACE = "\u007F";

export async function ask(question: string, fallback = ""): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const suffix = fallback ? ` [${fallback}]` : "";

  try {
    const answer = (await rl.question(`${question}${suffix}: `)).trim();

    return answer || fallback;
  } finally {
    rl.close();
  }
}

export async function askRequired(question: string, fallback = ""): Promise<string> {
  for (;;) {
    const answer = await ask(question, fallback);

    if (answer) return answer;

    console.log("This one is required.");
  }
}

export async function confirm(question: string, fallback: boolean): Promise<boolean> {
  const answer = (await ask(`${question} (${fallback ? "Y/n" : "y/N"})`)).toLowerCase();

  if (!answer) return fallback;

  return answer.startsWith("y");
}

export function askSecret(question: string): Promise<string> {
  if (!process.stdin.isTTY) return ask(question);

  process.stdout.write(`${question}: `);

  return new Promise((resolve) => {
    let value = "";
    const stdin = process.stdin;

    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === CTRL_C) {
          process.stdout.write("\n");
          process.exit(130);
        }

        if (char === "\r" || char === "\n") {
          stdin.off("data", onData);
          stdin.setRawMode(false);
          stdin.pause();
          process.stdout.write("\n");
          resolve(value.trim());

          return;
        }

        value = char === BACKSPACE ? value.slice(0, -1) : value + char;
      }
    };

    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.resume();
    stdin.on("data", onData);
  });
}

export async function waitForEnter(message: string): Promise<void> {
  await ask(`${message} Press Enter to continue`);
}
