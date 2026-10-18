import {
  Body,
  Container,
  Head,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
  render,
} from "@react-email/components";

interface BroadcastEmailProps {
  subject: string;
  bodyText: string;
  orgName: string;
  eventName: string;
  unsubscribeUrl: string;
}

type Line = { id: string; text: string; isLast: boolean };
type Paragraph = { id: string; lines: Line[] };

// Text-only for now: the body is split into paragraphs on blank lines, and each
// paragraph's single newlines become soft line breaks. Positional ids are
// assigned here (not at render time) so repeated lines still get stable keys
// without relying on the array index inside JSX.
function toParagraphs(bodyText: string): Paragraph[] {
  return bodyText
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.split("\n"))
    .filter((lines) => lines.some((line) => line.trim() !== ""))
    .map((lines, paragraphIndex) => ({
      id: `p${paragraphIndex}`,
      lines: lines.map((text, lineIndex) => ({
        id: `p${paragraphIndex}l${lineIndex}`,
        text,
        isLast: lineIndex === lines.length - 1,
      })),
    }));
}

function Paragraph({ lines }: { lines: Line[] }) {
  return (
    <Text style={{ fontSize: "15px", lineHeight: "24px", color: "#18181b" }}>
      {lines.map((line) => (
        <span key={line.id}>
          {line.text}
          {line.isLast ? null : <br />}
        </span>
      ))}
    </Text>
  );
}

function BroadcastEmail({
  subject,
  bodyText,
  orgName,
  eventName,
  unsubscribeUrl,
}: BroadcastEmailProps) {
  const paragraphs = toParagraphs(bodyText);

  return (
    <Html>
      <Head />
      <Preview>{subject}</Preview>
      <Body style={{ backgroundColor: "#f4f4f5", fontFamily: "sans-serif" }}>
        <Container style={{ padding: "24px", maxWidth: "560px" }}>
          <Section>
            {paragraphs.map((paragraph) => (
              <Paragraph key={paragraph.id} lines={paragraph.lines} />
            ))}
          </Section>
          <Hr style={{ borderColor: "#e4e4e7", margin: "24px 0" }} />
          <Text style={{ color: "#71717a", fontSize: "12px" }}>
            You&apos;re receiving this because you registered for {eventName} with {orgName}.{" "}
            <Link href={unsubscribeUrl} style={{ color: "#71717a", textDecoration: "underline" }}>
              Unsubscribe from these emails
            </Link>
            .
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

export function renderBroadcastEmail(props: BroadcastEmailProps): Promise<string> {
  return render(<BroadcastEmail {...props} />);
}
