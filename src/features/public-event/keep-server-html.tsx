const UNTOUCHED = { __html: "" };

/**
 * Hydrates over a `<div>` from the server render and leaves its content on screen, whatever it is.
 *
 * React ignores the content of an element with `dangerouslySetInnerHTML` when it hydrates, and this
 * passes only a constant empty string. Rendered in a page that has already hydrated, it is empty.
 */
export function KeepServerHtml() {
  return <div suppressHydrationWarning dangerouslySetInnerHTML={UNTOUCHED} />;
}
