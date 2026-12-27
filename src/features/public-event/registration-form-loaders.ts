import { Data, Result } from "effect";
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
   * Downloads the form unless it already has. A later call after a failure tries again.
   *
   * @returns The form, or `FormDownloadError` when the download fails.
   */
  readonly load: () => Promise<Result.Result<ComponentType<P>, FormDownloadError>>;
  /** Hands over the form from a chunk that imports it statically, so it renders without a download. */
  readonly provide: (component: ComponentType<P>) => void;
};

function formLoader<P>(form: FormName, download: () => Promise<ComponentType<P>>): FormLoader<P> {
  let loaded: ComponentType<P> | undefined;

  return {
    loaded: () => loaded,
    load: async () => {
      if (loaded) return Result.succeed(loaded);

      try {
        loaded = await download();

        return Result.succeed(loaded);
      } catch (cause) {
        return Result.fail(
          new FormDownloadError({
            operation: "downloadForm",
            reason: "ImportFailed",
            form,
            message: `Could not download the ${form} form`,
            cause,
          }),
        );
      }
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
  void registrationFormLoader.load();
}
