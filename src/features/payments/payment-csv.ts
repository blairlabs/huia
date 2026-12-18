import { buildCsvTable, csvDateTimeHeader, csvFilename, formatCsvDateTime } from "@/lib/csv";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { centsToPrice, CURRENCY_CODE } from "@/shared/money";
import { disputeStatusLabels } from "@/shared/payment-disputes";
import { paymentStateLabels } from "@/shared/payments";

/** Payment row exported to CSV, keeping only the written fields and using the Checkout ID as a string. */
export type CsvPayment = Omit<
  FunctionReturnType<typeof api.payments.exportByIds>[number],
  "_id" | "stripeUrl"
> & { _id: string };

function csvAmount(cents: number | undefined): string {
  return cents === undefined ? "" : centsToPrice(cents).toFixed(2);
}

/** Builds the CRLF-delimited payments CSV in the given time zone, with optional header and dollars-formatted amounts and discounts. */
export function buildPaymentsCsv(
  payments: CsvPayment[],
  timeZone: string,
  options: { includeHeader?: boolean } = {},
) {
  const headers = [
    "Checkout ID",
    "Name",
    "Email",
    csvDateTimeHeader("Started at", timeZone),
    "Status",
    `Amount (${CURRENCY_CODE})`,
    "Discount code",
    `Discount (${CURRENCY_CODE})`,
    csvDateTimeHeader("Completed at", timeZone),
    "Payment dispute",
    "Stripe payment",
  ];

  const rows = payments.map((payment) => [
    payment._id,
    payment.attendeeName,
    payment.attendeeEmail,
    formatCsvDateTime(payment._creationTime, timeZone),
    paymentStateLabels[payment.state],
    csvAmount(payment.amountCents),
    payment.discount?.code ?? "",
    csvAmount(payment.discount?.amountCents),
    formatCsvDateTime(payment.completedAt ?? undefined, timeZone),
    payment.disputeStatus ? disputeStatusLabels[payment.disputeStatus] : "",
    payment.stripePaymentIntentId ?? "",
  ]);

  return buildCsvTable(headers, rows, options);
}

/** Returns the payments CSV filename for an Event slug. */
export function paymentsCsvFilename(slug: string) {
  return csvFilename(slug, "payments");
}
