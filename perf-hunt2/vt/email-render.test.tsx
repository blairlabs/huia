import { test } from "vitest";
import { renderBroadcastEmail } from "@/convex/communications/emails/broadcast";
import { renderConfirmationEmail } from "@/convex/communications/emails/confirmation";

const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const body = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Hello {{name}}" }] },
    ...Array.from({ length: 12 }, (_, i) =>
      para(
        `Paragraph ${i} with some details about the event, parking, timings and what to bring. Dietary: {{dietary}}.`,
      ),
    ),
  ],
};

async function time(label: string, n: number, fn: () => Promise<unknown>) {
  for (let i = 0; i < 20; i++) await fn();
  const t: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = performance.now();
    await fn();
    t.push(performance.now() - s);
  }
  t.sort((a, b) => a - b);
  console.log(
    label,
    "p50",
    t[Math.floor(n / 2)].toFixed(2),
    "ms p90",
    t[Math.floor(n * 0.9)].toFixed(2),
    "ms",
  );
}

test("email render cost", async () => {
  await time("broadcast", 300, () =>
    renderBroadcastEmail({
      subject: "Hello",
      body: body as never,
      vars: { name: "Ada", dietary: "Vegan" },
      brand: { name: "Org" },
      eventName: "Test Event",
    }),
  );
  await time("confirmation", 300, () =>
    renderConfirmationEmail({
      attendeeName: "Ada",
      eventName: "Test Event",
      brand: { name: "Org" },
      refundPolicyUrl: null,
      ticketUrl: "https://huia.test/t/token",
      calendarLinks: null,
    }),
  );
}, 120000);
