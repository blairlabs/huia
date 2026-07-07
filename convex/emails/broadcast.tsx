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

// Text-only for now: the body is split into paragraphs on blank lines, and each
// paragraph's single newlines become soft line breaks.
function toParagraphs(bodyText: string): { key: string; lines: string[] }[] {
  return bodyText
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.split("\n"))
    .filter((lines) => lines.some((line) => line.trim() !== ""))
    .map((lines, index) => ({ key: `${index}:${lines.join("\n")}`, lines }));
}

function Paragraph({ lines }: { lines: string[] }) {
  const lastIndex = lines.length - 1;
  return (
    <Text style={{ fontSize: "15px", lineHeight: "24px", color: "#18181b" }}>
      {lines.map((line, lineIndex) => (
        // eslint-disable-next-line react/no-array-index-key -- static, once-rendered email; lines can repeat so content alone isn't a stable key
        <span key={`${lineIndex}:${line}`}>
          {line}
          {lineIndex < lastIndex ? <br /> : null}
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
              <Paragraph key={paragraph.key} lines={paragraph.lines} />
            ))}
          </Section>
          <Hr style={{ borderColor: "#e4e4e7", margin: "24px 0" }} />
          <Text style={{ color: "#71717a", fontSize: "12px" }}>
            You're receiving this because you registered for {eventName} with {orgName}.{" "}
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
