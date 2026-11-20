import { expect, test } from "vite-plus/test";
import { formatDotenvValue, parseDotenv } from "./dotenv.ts";

test("a value written to .env reads back unchanged", () => {
  const values = ["prod:happy-otter-123|eyJ2MiI6ImFiYyJ9", "Example Club <events@example.org>", ""];

  for (const value of values) {
    expect(parseDotenv(`NAME=${formatDotenvValue(value)}\n`).get("NAME")).toBe(value);
  }
});

test("a value that would break the .env file is refused", () => {
  expect(() => formatDotenvValue("line one\nline two")).toThrow("cannot contain newlines");
});
