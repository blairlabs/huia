import { expect, test } from "vite-plus/test";
import { confirmationResendNotice } from "@/features/tickets/confirmation-resend";

test("a sent ticket resend confirms the address the ticket went to", () => {
  expect(confirmationResendNotice({ status: "sent", handoff: "sent" }, "ada@example.com")).toEqual({
    kind: "success",
    message: "We've emailed your ticket to ada@example.com.",
  });
});

test("a missing ticket resend explains the ticket details could not be found", () => {
  expect(confirmationResendNotice({ status: "missing" }, "ada@example.com")).toEqual({
    kind: "error",
    message: "We could not find the details for this ticket. Contact the organisation.",
  });
});

test("a suppressed ticket resend explains why the address was not emailed", () => {
  expect(
    confirmationResendNotice({ status: "suppressed", reason: "hard_bounce" }, "ada@example.com"),
  ).toEqual({
    kind: "error",
    message: "Email not sent: this address bounced permanently",
  });
});

test("an unknown ticket resend status is a defect", () => {
  expect(() =>
    confirmationResendNotice(
      // @ts-expect-error -- Simulate a runtime status outside the closed union.
      { status: "unknown" },
      "ada@example.com",
    ),
  ).toThrow("Unhandled union case");
});
