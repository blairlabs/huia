import { expect, test } from "vite-plus/test";
import { stripePaymentDashboardUrl } from "@/convex/checkouts/stripeDashboard";

test("links a live payment to Stripe's live dashboard", () => {
  expect(stripePaymentDashboardUrl("pi_live", "sk_live_fixture")).toBe(
    "https://dashboard.stripe.com/payments/pi_live",
  );
  expect(stripePaymentDashboardUrl("pi_live", "rk_live_fixture")).toBe(
    "https://dashboard.stripe.com/payments/pi_live",
  );
});

test("links any other payment to Stripe's test dashboard", () => {
  expect(stripePaymentDashboardUrl("pi_test", "sk_test_fixture")).toBe(
    "https://dashboard.stripe.com/test/payments/pi_test",
  );
  expect(stripePaymentDashboardUrl("pi_test", "local-emulator-key")).toBe(
    "https://dashboard.stripe.com/test/payments/pi_test",
  );
});
