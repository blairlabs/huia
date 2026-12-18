import { ConvexError } from "convex/values";

/** Opens a blank tab synchronously during a user click and navigates it to the URL returned by `loadUrl`, closing the tab on failure and raising a `ConvexError` if blocked or unavailable. */
export async function openUrlInClickTab(
  loadUrl: () => Promise<string | null>,
  unavailableMessage: string,
): Promise<void> {
  const tab = window.open("", "_blank");

  if (!tab) throw new ConvexError("Your browser blocked the receipt tab.");

  tab.opener = null;

  try {
    const url = await loadUrl();

    if (!url) throw new ConvexError(unavailableMessage);

    tab.location.href = url;
  } catch (err) {
    tab.close();
    throw err;
  }
}
