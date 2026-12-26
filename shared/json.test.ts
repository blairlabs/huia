import * as Result from "effect/Result";
import { expect, test } from "vite-plus/test";
import { JsonParseError, parseJson } from "@/shared/json";

test("parseJson parses valid JSON primitives, arrays, and objects", () => {
  const parsedObject = parseJson(
    '{"id":"re_123","count":2,"ok":true,"extra":null,"items":[1,"a"]}',
  );

  expect(Result.isSuccess(parsedObject) ? parsedObject.success : null).toEqual({
    id: "re_123",
    count: 2,
    ok: true,
    extra: null,
    items: [1, "a"],
  });

  const parsedString = parseJson('"hello"');

  expect(Result.isSuccess(parsedString) ? parsedString.success : null).toBe("hello");
});

test("parseJson returns JsonParseError with a SyntaxError cause on invalid JSON", () => {
  for (const raw of ["{invalid", "", "undefined"]) {
    const parsed = parseJson(raw);
    const failure = Result.isFailure(parsed) ? parsed.failure : null;

    expect(failure).toBeInstanceOf(JsonParseError);
    expect(failure).toMatchObject({
      operation: "parseJson",
      reason: "InvalidSyntax",
    });
    expect(failure?.cause).toBeInstanceOf(SyntaxError);
  }
});
