import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { TextLink } from "@/components/text-link";

const NEW_TAB_NOTICE = "(opens in a new tab)";

function RouterLink({ children, ...props }: ComponentProps<"a">) {
  return <a {...props}>{children}</a>;
}

test("a link that opens a new tab shows the arrow and tells screen readers", () => {
  const markup = renderToStaticMarkup(
    <TextLink href="https://example.org/terms" target="_blank" rel="noreferrer">
      Terms
    </TextLink>,
  );

  expect(markup).toContain("lucide-arrow-up-right");
  expect(markup).toContain(NEW_TAB_NOTICE);
});

test("a composed link that opens a new tab is marked the same way", () => {
  const markup = renderToStaticMarkup(
    <TextLink
      render={<RouterLink href="https://example.org/terms" target="_blank" rel="noreferrer" />}
    >
      Terms
    </TextLink>,
  );

  expect(markup).toContain("lucide-arrow-up-right");
  expect(markup).toContain(NEW_TAB_NOTICE);
});

test("a same-tab link carries no new-tab marker", () => {
  const markup = renderToStaticMarkup(<TextLink href="/dashboard/events">Events</TextLink>);

  expect(markup).not.toContain("lucide-arrow-up-right");
  expect(markup).not.toContain(NEW_TAB_NOTICE);
});

test("a composed link marks itself by the target it actually opens in", () => {
  const markup = renderToStaticMarkup(
    <TextLink target="_blank" render={<RouterLink href="/dashboard/events" target="_self" />}>
      Events
    </TextLink>,
  );

  expect(markup).toContain('target="_self"');
  expect(markup).not.toContain(NEW_TAB_NOTICE);
});
