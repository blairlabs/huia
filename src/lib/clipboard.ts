/** Copies `text` to the browser clipboard, returning `false` when the Clipboard API is unavailable or rejects. */
export async function copyText(text: string): Promise<boolean> {
  try {
    const clipboard = globalThis.navigator?.clipboard;

    if (!clipboard) return false;

    await clipboard.writeText(text);

    return true;
  } catch {
    return false;
  }
}
