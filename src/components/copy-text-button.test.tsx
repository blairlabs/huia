import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { CopyTextButton, MaskedText } from "@/components/copy-text-button";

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

test("masked text is blurred but keeps its value", () => {
  const markup = renderToStaticMarkup(<MaskedText value="(ana@example.com)" />);

  expect(markup).toContain("blur-[5px]");
  expect(markup).toContain("(ana@example.com)");
});
