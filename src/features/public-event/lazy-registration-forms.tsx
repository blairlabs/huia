import { Suspense, lazy, useEffect, useState } from "react";
import type { ComponentProps, ComponentType } from "react";
import { CatchBoundary } from "@tanstack/react-router";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  FormDownloadError,
  registrationFormLoader,
  waitlistFormLoader,
} from "@/features/public-event/registration-form-loaders";
import type { FormLoader } from "@/features/public-event/registration-form-loaders";
import type { RegistrationForm as LoadedRegistrationForm } from "@/features/registration/registration-form";
import type { WaitlistForm as LoadedWaitlistForm } from "@/features/public-event/waitlist-form";

function FormDownloading() {
  return (
    <div className="flex min-h-48 items-center justify-center">
      <Spinner className="size-5 text-muted-foreground" />
    </div>
  );
}

function FormDownloadFailed({ error, reset }: ErrorComponentProps) {
  if (!(error instanceof FormDownloadError)) throw error;

  return (
    <Alert variant="error">
      <AlertTitle>Could not load the form</AlertTitle>
      <AlertDescription>Check your connection, then try again.</AlertDescription>
      <AlertAction>
        <Button size="sm" variant="outline" onClick={reset}>
          Try again
        </Button>
      </AlertAction>
    </Alert>
  );
}

function OnShown({ onShown }: { onShown: () => void }) {
  useEffect(() => onShown(), [onShown]);

  return null;
}

/** A new lazy component per attempt, because React.lazy keeps a failed download for good. */
function lazyComponent<P extends object>(loader: FormLoader<P>) {
  return lazy(async () => ({ default: await loader.load() }));
}

/**
 * Renders the loader's form, with a spinner while it downloads and an error with a retry button
 * if the download fails. A form that has already downloaded renders without suspending.
 */
function LazyForm<P extends object>({
  loader,
  formProps,
  onShown,
}: {
  loader: FormLoader<P>;
  formProps: P;
  onShown?: () => void;
}) {
  const [Component, setComponent] = useState<ComponentType<P>>(
    () => loader.loaded() ?? lazyComponent(loader),
  );

  return (
    <CatchBoundary
      getResetKey={() => 0}
      onCatch={(error) => {
        if (error instanceof FormDownloadError) setComponent(() => lazyComponent(loader));
      }}
      errorComponent={FormDownloadFailed}
    >
      <Suspense fallback={<FormDownloading />}>
        <Component {...formProps} />
        {onShown ? <OnShown onShown={onShown} /> : null}
      </Suspense>
    </CatchBoundary>
  );
}

/**
 * The Registration form, downloaded on first render unless `preloadRegistrationForm` got it first.
 * `onShown` runs once the form is on screen, which can be after a download.
 */
export function LazyRegistrationForm({
  onShown,
  ...props
}: ComponentProps<typeof LoadedRegistrationForm> & { onShown?: () => void }) {
  return <LazyForm loader={registrationFormLoader} formProps={props} onShown={onShown} />;
}

/** The Waitlist form, downloaded on first render. */
export function LazyWaitlistForm(props: ComponentProps<typeof LoadedWaitlistForm>) {
  return <LazyForm loader={waitlistFormLoader} formProps={props} />;
}
