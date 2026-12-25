import { act, createElement } from "react";
import type { FunctionComponent, PropsWithChildren } from "react";
import { createRoot } from "react-dom/client";
import { vi } from "vite-plus/test";
import { itemAt } from "@/shared/item-at-test-helper";

/** Stubs the parts of a window and a container element that React's client renderer reads for a tree with no elements of its own. The caller unstubs the globals. */
function stubRootContainer() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), globalThis.window, { HTMLIFrameElement: EventTarget }),
  );

  return Object.assign(new EventTarget(), {
    nodeType: 1,
    tagName: "DIV",
    namespaceURI: "http://www.w3.org/1999/xhtml",
    ownerDocument: new EventTarget(),
  });
}

/**
 * Runs `useHook` in a mounted component that renders nothing, so its state, effects and unmounting work without a DOM. `wrapper` provides context and must render nothing but its children. Stubs `window`, keeping the properties of one the test stubbed first; the test file calls `vi.unstubAllGlobals()` after each test.
 *
 * @returns `current`, which reads the latest render's value, and `unmount`.
 */
export function renderHook<T>(useHook: () => T, wrapper?: FunctionComponent<PropsWithChildren>) {
  const renders: T[] = [];

  function HookProbe() {
    renders.push(useHook());

    return null;
  }

  // @ts-expect-error -- React listens for events on this container and reads the stubbed fields; no element renders into it.
  const root = createRoot(stubRootContainer());
  const probe = createElement(HookProbe);

  act(() => root.render(wrapper ? createElement(wrapper, null, probe) : probe));

  return {
    current: () => itemAt(renders, renders.length - 1),
    unmount: () => act(() => root.unmount()),
  };
}
