import { render } from "react-email";
import { EmailLayout, FooterText, Paragraph } from "@/convex/communications/emails/layout";

interface BroadcastEmailProps {
  subject: string;
  bodyText: string;
  orgName: string;
  eventName: string;
}

type Line = { id: string; text: string; isLast: boolean };

type BodyParagraph = { id: string; lines: Line[] };

function toParagraphs(bodyText: string): BodyParagraph[] {
  return bodyText
    .replaceAll("\r\n", "\n")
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

function BroadcastEmail({ subject, bodyText, orgName, eventName }: BroadcastEmailProps) {
  const paragraphs = toParagraphs(bodyText);

  return (
    <EmailLayout
      preview={subject}
      footer={
        <FooterText>
          You&apos;re receiving this because you registered for {eventName} with {orgName}.
        </FooterText>
      }
    >
      {paragraphs.map((paragraph) => (
        <Paragraph key={paragraph.id}>
          {paragraph.lines.map((line) => (
            <span key={line.id}>
              {line.text}
              {line.isLast ? null : <br />}
            </span>
          ))}
        </Paragraph>
      ))}
    </EmailLayout>
  );
}

export function renderBroadcastEmail(props: BroadcastEmailProps): Promise<string> {
  return render(<BroadcastEmail {...props} />);
}
