// @vitest-environment happy-dom
import { act } from "react";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vite-plus/test";
import { SponsorLogos } from "@/features/badges/sponsor-logos";
import { shouldNeverHappen } from "@/shared/defects";
import { asId } from "@/shared/ids";

function mountRemoveButton() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  onTestFinished(() => {
    act(() => root.unmount());
    container.remove();
  });

  act(() =>
    root.render(
      <ConvexProvider client={new ConvexReactClient("https://example.convex.cloud")}>
        <SponsorLogos
          eventId={asId<"events">("event")}
          logos={[
            { storageId: asId<"_storage">("logo"), url: "https://example.org/logo.png", order: 0 },
          ]}
          templateSaved
          labelledBy="sponsor-logos"
        />
      </ConvexProvider>,
    ),
  );

  return (
    container.querySelector('[aria-label="Remove sponsor logo"]') ??
    shouldNeverHappen("The sponsor logo has no Remove button.")
  );
}

/** The browser clicks a focused button on Enter or Space only if nothing prevents the keydown. */
test.each(["Enter", "Space"])("%s on Remove sponsor logo is left to the button", (code) => {
  const removeButton = mountRemoveButton();
  const keydown = new KeyboardEvent("keydown", { code, bubbles: true, cancelable: true });

  act(() => void removeButton.dispatchEvent(keydown));

  expect(keydown.defaultPrevented).toBe(false);
});
