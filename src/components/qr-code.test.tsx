import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { QRCode } from "@/components/qr-code";

test("renders the fallback in place of the symbol when the value cannot be encoded", () => {
  const markup = renderToStaticMarkup(
    <QRCode value={"a".repeat(8_000)} errorCorrectionLevel="H" fallback={<p>Retrying</p>} />,
  );

  expect(markup).toContain("Retrying");
  expect(markup).not.toContain("<svg");
});

test("renders the symbol and not the fallback for an encodable value", () => {
  const markup = renderToStaticMarkup(<QRCode value="ticket-payload" fallback={<p>Retrying</p>} />);

  expect(markup).toContain("<svg");
  expect(markup).not.toContain("Retrying");
});
