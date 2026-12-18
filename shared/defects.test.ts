import { describe, expect, it } from "vite-plus/test";
import { casesHandled, shouldNeverHappen } from "@/shared/defects";

describe("defect helpers", () => {
  it("throws an Error with a default or caller-supplied invariant message", () => {
    expect(() => shouldNeverHappen()).toThrow(new Error("Internal invariant violated"));
    expect(() => shouldNeverHappen("Missing active session")).toThrow(
      new Error("Missing active session"),
    );
  });

  it("throws for a runtime union mismatch without leaking the unexpected value", () => {
    expect(() => {
      // @ts-expect-error -- Simulate runtime data that violates the static union contract.
      casesHandled({ secret: "private payload" });
    }).toThrow(/^Unhandled union case$/);
    expect(() => {
      // @ts-expect-error -- Simulate runtime data that violates the static union contract.
      casesHandled({ secret: "private payload" }, "Unknown email seed");
    }).toThrow(/^Unknown email seed$/);
  });
});
