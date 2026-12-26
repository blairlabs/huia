import { Data } from "effect";
import type { ComponentType } from "react";

type FormName = "registration" | "waitlist";

/** Failure to download a form's code, usually because the connection dropped. */
export class FormDownloadError extends Data.TaggedError("FormDownloadError")<{
  readonly operation: "downloadForm";
  readonly reason: "ImportFailed";
  readonly form: FormName;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Loader that downloads a form component once and remembers it, so a later render need not wait. */
export type FormLoader<P> = {
  /** The form, once a download has finished. */
  readonly loaded: () => ComponentType<P> | undefined;
  /**
   * Downloads the form. A later call after a failure tries again.
   *
   * @throws {FormDownloadError} When the download fails, because `React.lazy` needs a rejection.
   */
  readonly load: () => Promise<ComponentType<P>>;
  /** Hands over the form from a chunk that imports it statically, so it renders without a download. */
  readonly provide: (component: ComponentType<P>) => void;
};

function formLoader<P>(form: FormName, download: () => Promise<ComponentType<P>>): FormLoader<P> {
  let loaded: ComponentType<P> | undefined;

  return {
    loaded: () => loaded,
    load: async () => {
      try {
        loaded = await download();
      } catch (cause) {
        throw new FormDownloadError({
          operation: "downloadForm",
          reason: "ImportFailed",
          form,
          message: `Could not download the ${form} form`,
          cause,
        });
      }

      return loaded;
    },
    provide: (component) => {
      loaded = component;
    },
  };
}

/** Loader for the Registration form, which the public Event page shows after Register is pressed. */
export const registrationFormLoader = formLoader(
  "registration",
  async () => (await import("@/features/registration/registration-form")).RegistrationForm,
);

/** Loader for the Waitlist form, which the public Event page shows when the Event is full or not yet open. */
export const waitlistFormLoader = formLoader(
  "waitlist",
  async () => (await import("@/features/public-event/waitlist-form")).WaitlistForm,
);

/**
 * Starts downloading the Registration form, so it shows at once when someone presses Register.
 * A failure is ignored here: rendering the form downloads it again and reports the error.
 */
export function preloadRegistrationForm(): void {
  registrationFormLoader.load().catch(() => undefined);
}
