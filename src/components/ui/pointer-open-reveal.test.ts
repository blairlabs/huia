import { expect, test } from "vite-plus/test";
import { openedByPointer } from "@/components/ui/pointer-open-reveal";

test.each([
  ["a mouse trigger click", { detail: 1, type: "click" }, "trigger-press", true],
  ["a touch trigger click", { detail: 1, type: "click" }, "trigger-press", true],
  ["a keyboard trigger click", { detail: 0, type: "click" }, "trigger-press", false],
  ["a key press", { type: "keydown" }, "trigger-press", false],
  ["a mouse press on the input", { detail: 1, type: "mousedown" }, "input-press", true],
  ["typing", { type: "input" }, "input-change", false],
  ["arrow-key navigation", { type: "keydown" }, "list-navigation", false],
  ["a programmatic open", { type: "click" }, "imperative-action", false],
])("%s %s", (_name, event, reason, expected) => {
  expect(openedByPointer({ event, reason })).toBe(expected);
});
