import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { PublicEventBanner } from "@/features/public-event/public-event-banner";

const legacyUrl = "https://example.com/legacy.png";

test("the legacy Public Event banner has the original source and no responsive descriptors", () => {
  const markup = renderToStaticMarkup(
    <PublicEventBanner imageUrl={legacyUrl} imageSrcSet={null} />,
  );

  expect(markup).toContain(`src="${legacyUrl}"`);
  expect(markup).toContain('alt=""');
  expect(markup).not.toMatch(/(?:srcset|sizes)=/iu);
});

test("the Public Event banner is omitted when there is no image", () => {
  expect(renderToStaticMarkup(<PublicEventBanner imageUrl={null} imageSrcSet={null} />)).toBe("");
});
