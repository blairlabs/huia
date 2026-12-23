import { expect, test } from "vite-plus/test";
import { errorLogFields } from "@/shared/error-log-fields";

test("an error and its cause chain are listed outermost first, with codes where there are any", () => {
  const refused = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
  const fields = errorLogFields(new TypeError("fetch failed", { cause: refused }));

  expect(fields).toMatchObject({
    errorNames: ["TypeError", "Error"],
    errorMessages: ["fetch failed", "connect ECONNREFUSED"],
    errorCodes: [null, "ECONNREFUSED"],
  });
  expect(fields.errorStacks).toEqual([
    expect.stringContaining("error-log-fields.test"),
    expect.stringContaining("error-log-fields.test"),
  ]);
});

test("email addresses, Ticket tokens and query strings are replaced in the messages and stacks of the whole chain", () => {
  const fields = errorLogFields(
    new Error("Rejected ana@example.com", {
      cause: new Error("GET https://huia.example/t/tok_secret?cs=cs_1 failed for ben@example.com"),
    }),
  );

  expect(fields.errorMessages).toEqual([
    "Rejected [email]",
    "GET https://huia.example/t/:token failed for [email]",
  ]);
  expect(JSON.stringify(fields)).not.toMatch(/ana@|ben@|tok_secret|cs_1/);
});

test("a long message is cut and does not push the frames out of the stack", () => {
  const fields = errorLogFields(new Error(`Rejected value ${"x ".repeat(50_000)}`));

  expect(JSON.stringify(fields).length).toBeLessThan(5000);
  expect(fields.errorStacks).toEqual([expect.stringMatching(/^at /)]);
});

test("a thrown string is scrubbed and any other thrown value is not logged", () => {
  expect(errorLogFields("No ticket for ana@example.com").errorMessages).toEqual([
    "No ticket for [email]",
  ]);
  expect(JSON.stringify(errorLogFields({ email: "ana@example.com" }))).not.toContain("ana@");
});
