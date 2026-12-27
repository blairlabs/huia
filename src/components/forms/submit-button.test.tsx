// @vitest-environment happy-dom
import { act, useLayoutEffect, useRef } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { BaseSubmitButton } from "@/components/forms/submit-button";

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

function addContainer(html = "") {
  const container = document.createElement("div");
  container.innerHTML = html;
  document.body.append(container);
  onTestFinished(() => container.remove());

  return container;
}

function submitButton(container: HTMLElement) {
  const button = container.querySelector("button");

  if (!button) throw new Error("The form has no button.");

  return button;
}

test("a server-rendered form can be submitted once its page is ready, and not before", async () => {
  const onSubmit = vi.fn<() => void>();

  const form = (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <BaseSubmitButton>Register</BaseSubmitButton>
    </form>
  );

  const container = addContainer(renderToString(form));
  const submitted = vi.fn<(event: Event) => void>((event) => event.preventDefault());
  container.addEventListener("submit", submitted);

  submitButton(container).click();
  expect(submitted).not.toHaveBeenCalled();

  const root = await act(() => hydrateRoot(container, form));
  onTestFinished(() => act(() => root.unmount()));

  submitButton(container).click();
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

test("a form opened on a page that is ready can be submitted from its first render", () => {
  const disabledAtCommit: boolean[] = [];

  function Dialog() {
    const formRef = useRef<HTMLFormElement>(null);

    useLayoutEffect(() => {
      if (formRef.current) disabledAtCommit.push(submitButton(formRef.current).disabled);
    });

    return (
      <form ref={formRef}>
        <BaseSubmitButton>Save</BaseSubmitButton>
      </form>
    );
  }

  const root = createRoot(addContainer());
  onTestFinished(() => act(() => root.unmount()));
  act(() => root.render(<Dialog />));

  expect(disabledAtCommit).toEqual([false]);
});
