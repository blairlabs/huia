/** Cuts text to at most `maxLength` UTF-16 code units without splitting an emoji or other surrogate pair, because Convex refuses half of one and fails the whole function. */
export function cutText(value: string, maxLength: number): string {
  return value.slice(0, maxLength).replace(/[\uD800-\uDBFF]$/, "");
}
