import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { CopyTextButton } from "@/components/copy-text-button";

test("a masked contact detail starts blurred and offers a reveal", () => {
  const markup = renderToStaticMarkup(
    <CopyTextButton masked subject="email address" value="ana@example.com" />,
  );

  expect(markup).toContain("blur-[5px]");
  expect(markup).toContain("ana@example.com");
  expect(markup).toContain("Reveal email address ana@example.com");
});

test("an unmasked contact detail renders legibly and offers a copy", () => {
  const markup = renderToStaticMarkup(<CopyTextButton subject="code" value="ABC123" />);

  expect(markup).not.toContain("blur-[5px]");
  expect(markup).toContain("Copy code ABC123");
});

test("a URL renders in monospace and respects disabled state", () => {
  const enabledMarkup = renderToStaticMarkup(
    <CopyTextButton subject="URL" value="https://events.example.org/mcp" />,
  );

  expect(enabledMarkup).toContain("font-mono");
  expect(enabledMarkup).toContain("Copy URL https://events.example.org/mcp");
  expect(enabledMarkup).not.toMatch(/\sdisabled[=\s>]/u);

  const disabledMarkup = renderToStaticMarkup(
    <CopyTextButton disabled subject="URL" value="https://events.example.org/mcp" />,
  );

  expect(disabledMarkup).toMatch(/\sdisabled[=\s>]/u);
});
