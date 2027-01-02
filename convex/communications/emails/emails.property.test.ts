// @vitest-environment happy-dom
import { it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import { beforeAll, expect } from "vite-plus/test";
import { renderBroadcastEmail } from "@/convex/communications/emails/broadcast";
import { renderCheckoutRefundEmail } from "@/convex/communications/emails/checkoutRefund";
import { renderConfirmationEmail } from "@/convex/communications/emails/confirmation";
import { renderTicketValidityEmail } from "@/convex/communications/emails/ticketValidity";
import { renderVerificationCodeEmail } from "@/convex/communications/emails/verificationCode";
import { renderWaitlistOpenEmail } from "@/convex/communications/emails/waitlistOpen";
import { itemAt } from "@/shared/item-at-test-helper";
import { propertyOptions, storedName, typedText } from "@/shared/typed-text-test-helper";

type TypedDetails = { name: string; event: string; organization: string; answer: string };

const TICKET_URL = "https://huia.test/t/token";

const EMAILS: readonly ((typed: TypedDetails) => Promise<string>)[] = [
  ({ name, event, organization }) =>
    renderConfirmationEmail({
      attendeeName: name,
      eventName: event,
      when: null,
      where: event,
      brand: { name: organization },
      refundPolicyUrl: null,
      ticketUrl: TICKET_URL,
      calendarLinks: null,
    }),
  ({ name, event, organization }) =>
    renderWaitlistOpenEmail({
      reason: "spot-opened",
      recipientName: name,
      eventName: event,
      brand: { name: organization },
      registrationUrl: TICKET_URL,
    }),
  ({ event, organization }) =>
    renderVerificationCodeEmail({
      code: "123456",
      eventName: event,
      brand: { name: organization },
      expiresInMinutes: 10,
    }),
  async ({ name, event, organization }) => {
    const { html } = await renderTicketValidityEmail({
      attendeeName: name,
      eventName: event,
      brand: { name: organization },
      ticketUrl: TICKET_URL,
      contactEmail: null,
      status: "void",
    });

    return html;
  },
  async ({ name, event, organization }) => {
    const { html } = await renderCheckoutRefundEmail({
      attendeeName: name,
      eventName: event,
      brand: { name: organization },
      contactEmail: null,
      outcome: "refunded",
    });

    return html;
  },
  ({ name, event, organization, answer }) =>
    renderBroadcastEmail({
      subject: event,
      body: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Hi {{name}}, {{answer}}." }] },
        ],
      },
      vars: { name, answer },
      brand: { name: organization },
      eventName: event,
    }),
];

const PLAIN: TypedDetails = {
  name: "PLAIN-NAME",
  event: "PLAIN-EVENT",
  organization: "PLAIN-ORGANIZATION",
  answer: "PLAIN-ANSWER",
};

function readEmail(html: string) {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  const preview = body.querySelector("[data-skip-in-text]");
  const previewMarkup = preview?.querySelectorAll(":not(div)").length;

  preview?.remove();

  const elements = Array.from(body.querySelectorAll("*"), (element) => [
    element.tagName,
    ...Array.from(element.attributes, ({ name, value }) => `${name}=${value}`),
  ]);

  return { previewMarkup, elements, text: body.textContent.replaceAll(/\r\n?/gu, "\n") };
}

/**
 * Lets the memory of a case's parsed documents be freed before the next case.
 *
 * happy-dom holds documents through weak references, which JavaScript keeps alive until the current
 * task ends, and a property test otherwise runs every case in one task.
 */
async function endTask(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve);
  });
}

let plainEmails: ReturnType<typeof readEmail>[] = [];

beforeAll(async () => {
  const rendered = await Promise.all(EMAILS.map((render) => render(PLAIN)));

  plainEmails = rendered.map((html) => readEmail(html));
});

it.effect.prop(
  "an email says exactly what was typed and gains no elements from it",
  {
    typed: Arbitrary.all({
      name: storedName(typedText),
      event: storedName(typedText),
      organization: storedName(typedText),
      answer: typedText,
    }),
  },
  ({ typed }) =>
    Effect.promise(async () => {
      const typedEmails = await Promise.all(EMAILS.map((render) => render(typed)));

      const typedByPlaceholder = new Map([
        [PLAIN.name, typed.name],
        [PLAIN.event, typed.event],
        [PLAIN.organization, typed.organization],
        [PLAIN.answer, typed.answer],
      ]);

      await endTask();

      for (const [index, html] of typedEmails.entries()) {
        const email = readEmail(html);
        const plain = itemAt(plainEmails, index);

        const expected = plain.text.replaceAll(
          /PLAIN-(?:NAME|EVENT|ORGANIZATION|ANSWER)/gu,
          (placeholder) => typedByPlaceholder.get(placeholder) ?? placeholder,
        );

        expect(html).not.toContain("\uFFFD");
        expect(email.previewMarkup).toBe(0);
        expect(email.elements).toEqual(plain.elements);
        expect(email.text).toBe(expected.replaceAll(/\r\n?/gu, "\n"));
      }
    }),
  propertyOptions(40),
);
