import {
  Suspense,
  createContext,
  lazy,
  use,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
} from "react";
import type { ComponentProps, ComponentType, MouseEventHandler } from "react";
import { CatchBoundary, useHydrated } from "@tanstack/react-router";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { KeepServerHtml } from "@/features/public-event/keep-server-html";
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

type FormDownloadState = {
  /** How many downloads of the form have failed in a row. */
  readonly failedDownloads: number;
  readonly onShown?: () => void;
  readonly onBack?: MouseEventHandler<HTMLButtonElement>;
};

const FormDownloadContext = createContext<FormDownloadState>({ failedDownloads: 0 });

function reloadPage() {
  window.location.reload();
}

/**
 * Offers another download after the first failure. After a second failure in a row it offers a
 * reload instead: Safari keeps a failed module of the form's import graph for the life of the page,
 * so only a reload downloads it again there.
 */
function FormDownloadFailed({ error, reset }: ErrorComponentProps) {
  const { failedDownloads, onShown, onBack } = use(FormDownloadContext);

  if (!(error instanceof FormDownloadError)) throw error;

  const offerReload = failedDownloads > 1;

  return (
    <Alert variant="error">
      <AlertTitle>Could not load the form</AlertTitle>
      <AlertDescription>
        {offerReload
          ? "Check your connection, then reload the page."
          : "Check your connection, then try again."}
      </AlertDescription>
      <AlertAction>
        <Button size="sm" variant="outline" onClick={offerReload ? reloadPage : reset}>
          {offerReload ? "Reload page" : "Try again"}
        </Button>
        {onBack ? (
          <Button size="sm" variant="ghost" onClick={onBack}>
            Back
          </Button>
        ) : null}
      </AlertAction>
      {onShown ? <OnShown onShown={onShown} /> : null}
    </Alert>
  );
}

function OnShown({ onShown }: { onShown: () => void }) {
  const shown = useEffectEvent(onShown);

  useEffect(() => shown(), []);

  return null;
}

/** Creates a new lazy component per attempt, because React.lazy keeps a failed download for good. */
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
  earlierFailures = 0,
  onShown,
  onBack,
}: {
  loader: FormLoader<P>;
  formProps: P;
  /** Downloads of this form that failed before it rendered here. */
  earlierFailures?: number;
  onShown?: () => void;
  onBack?: MouseEventHandler<HTMLButtonElement>;
}) {
  const [Component, setComponent] = useState<ComponentType<P>>(
    () => loader.loaded() ?? lazyComponent(loader),
  );

  const [failedDownloads, setFailedDownloads] = useState(earlierFailures);

  const downloadState = useMemo(
    () => ({ failedDownloads, onShown, onBack }),
    [failedDownloads, onShown, onBack],
  );

  return (
    <FormDownloadContext value={downloadState}>
      <CatchBoundary
        getResetKey={() => 0}
        onCatch={(error) => {
          if (!(error instanceof FormDownloadError)) return;

          setFailedDownloads((count) => count + 1);
          setComponent(() => lazyComponent(loader));
        }}
        errorComponent={FormDownloadFailed}
      >
        <Suspense fallback={<FormDownloading />}>
          <Component {...formProps} />
          {onShown ? <OnShown onShown={onShown} /> : null}
        </Suspense>
      </CatchBoundary>
    </FormDownloadContext>
  );
}

/**
 * Renders the Registration form, downloaded on first render unless `preloadRegistrationForm` got it first.
 * `onShown` runs once the form, or the error that replaces it, is on screen.
 */
export function LazyRegistrationForm({
  onShown,
  ...props
}: ComponentProps<typeof LoadedRegistrationForm> & { onShown?: () => void }) {
  return (
    <LazyForm
      loader={registrationFormLoader}
      formProps={props}
      onShown={onShown}
      onBack={props.onBack}
    />
  );
}

/**
 * Renders the Waitlist form, which is in the server render of the page. The server's form stays on
 * screen until its code has downloaded. A Suspense boundary alone would replace it with the spinner, because the
 * signed-in state above it changes just after the page hydrates.
 *
 * The server's form is inert, because the live form that replaces it would lose anything typed, and
 * submitting it would put the name and email in the URL.
 */
export function LazyWaitlistForm(props: ComponentProps<typeof LoadedWaitlistForm>) {
  const hydrated = useHydrated();
  const [keepServerForm, setKeepServerForm] = useState(!import.meta.env.SSR && !hydrated);
  const [earlierFailures, setEarlierFailures] = useState(0);

  useEffect(() => {
    waitlistFormLoader
      .load()
      .catch(() => setEarlierFailures(1))
      .finally(() => setKeepServerForm(false));
  }, []);

  if (keepServerForm) return <KeepServerHtml />;

  return (
    <div inert={import.meta.env.SSR}>
      <LazyForm loader={waitlistFormLoader} formProps={props} earlierFailures={earlierFailures} />
    </div>
  );
}
