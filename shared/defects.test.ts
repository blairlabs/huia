import { describe, expect, it } from "vite-plus/test";
import { casesHandled, shouldNeverHappen } from "@/shared/defects";

describe("defect helpers", () => {
  it("throws an Error with a default or caller-supplied invariant message", () => {
    expect(() => shouldNeverHappen()).toThrow(new Error("Internal invariant violated"));
    expect(() => shouldNeverHappen("Missing active session")).toThrow(
      new Error("Missing active session"),
    );
  });

  it("keeps the underlying failure as the cause without putting it in the message", () => {
    const cause = new TypeError("Invalid header value: s3cret");

    expect(() => shouldNeverHappen("The request could not be built.", cause)).toThrow(
      expect.objectContaining({ message: "The request could not be built.", cause }),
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
