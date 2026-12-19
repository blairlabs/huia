import { render, Text } from "react-email";
import {
  EmailLayout,
  FooterText,
  Paragraph,
  PrimaryButton,
} from "@/convex/communications/emails/layout";
import type { NotificationMessage } from "@/convex/notifications/notificationMessage";
import { safeText, truncate } from "@/shared/notification-content";
import type { NotificationBrand } from "@/shared/notification-content";

const SUBJECT_LIMIT = 200;
const BRAND_LIMIT = 256;
const PERSON_LIMIT = 256;

/** Rendered email payload containing a subject line and HTML body. */
export type NotificationEmail = {
  subject: string;
  html: string;
};

function brandName(brand: NotificationBrand): string {
  return safeText(brand.name, BRAND_LIMIT);
}

function notificationSubject(brand: NotificationBrand, title: string): string {
  return truncate(`${brandName(brand)}: ${title}`, SUBJECT_LIMIT);
}

function NotificationFooter({ brand }: { brand: NotificationBrand }) {
  return (
    <FooterText>
      {`You're receiving this because email notifications are on for ${brandName(brand)}.`}
    </FooterText>
  );
}

function NotificationEmailBody({
  brand,
  message,
}: {
  brand: NotificationBrand;
  message: NotificationMessage;
}) {
  const summary = message.person
    ? `${safeText(message.person, PERSON_LIMIT)} ${message.summary}`
    : message.summary;

  return (
    <EmailLayout
      brand={brand}
      preview={summary}
      heading={message.title}
      footer={<NotificationFooter brand={brand} />}
    >
      <Paragraph>{summary}</Paragraph>
      {message.fields.map((field) => (
        <Paragraph key={field.label}>
          <strong>{field.label}:</strong> {field.value}
        </Paragraph>
      ))}
      {message.url ? <PrimaryButton href={message.url}>Open dashboard</PrimaryButton> : null}
    </EmailLayout>
  );
}

/** Render an Organisation Notification email with truncated brand-prefixed subject, safe-text summary, detail fields, and optional dashboard link. */
export async function renderNotificationEmail(
  brand: NotificationBrand,
  message: NotificationMessage,
): Promise<NotificationEmail> {
  return {
    subject: notificationSubject(brand, message.title),
    html: await render(<NotificationEmailBody brand={brand} message={message} />),
  };
}

/** Render a test Notification email confirming that email delivery is connected for an Organisation. */
export async function renderNotificationTestEmail(
  brand: NotificationBrand,
): Promise<NotificationEmail> {
  const name = brandName(brand);

  return {
    subject: notificationSubject(brand, "test notification"),
    html: await render(
      <EmailLayout
        brand={brand}
        preview={`Email is connected to ${name}.`}
        heading="Test notification"
        footer={<NotificationFooter brand={brand} />}
      >
        <Paragraph>{`Email is connected to ${name}.`}</Paragraph>
      </EmailLayout>,
    ),
  };
}

/** Render a Notification channel verification email containing a one-time code and its expiry in minutes. */
export async function renderNotificationVerificationEmail(args: {
  brand: NotificationBrand;
  address: string;
  code: string;
  expiresInMinutes: number;
}): Promise<NotificationEmail> {
  const name = brandName(args.brand);

  return {
    subject: notificationSubject(args.brand, "Verify your email"),
    html: await render(
      <EmailLayout
        brand={args.brand}
        preview={`Verify your email for ${name}`}
        heading="Verify your email"
        footer={
          <FooterText>
            {`You're receiving this because this address was added to notifications for ${name}. If you didn't expect it, ignore this email.`}
          </FooterText>
        }
      >
        <Paragraph>
          {`Enter this code in Huia to start receiving notifications for ${name} at ${args.address}.`}
        </Paragraph>
        <Text className="my-4 text-3xl font-bold tracking-widest">{args.code}</Text>
        <Paragraph>{`The code expires in ${args.expiresInMinutes} minutes.`}</Paragraph>
      </EmailLayout>,
    ),
  };
}
