import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { NotificationFailureAlert } from "@/features/notifications/notification-card";

test("a failure shows its next step and the provider's own text on a second line", () => {
  const markup = renderToStaticMarkup(
    <NotificationFailureAlert
      title="Last delivery failed."
      failure={{ reason: "rejected", status: 400, detail: "user key is invalid" }}
      channel="pushover"
      context="delivery"
    />,
  );

  expect(markup).toContain(
    "Last delivery failed. Pushover refused the message (HTTP 400). Edit the notification to check its user key and application token.",
  );
  expect(markup).toContain("Pushover said: user key is invalid");
});

test("a legacy failure without a recorded reason shows the title and a generic next step", () => {
  const markup = renderToStaticMarkup(
    <NotificationFailureAlert
      title="Could not send the verification email."
      failure={null}
      channel="email"
      context="verification"
    />,
  );

  expect(markup).toContain("Could not send the verification email.");
  expect(markup).toContain("Resend the code.");
  expect(markup).not.toContain("said:");
});
