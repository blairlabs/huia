import { createContext, use, useEffect, useEffectEvent, useId, useMemo, useState } from "react";
import type { ComponentProps, MouseEventHandler, ReactNode } from "react";
import { CatchBoundary } from "@tanstack/react-router";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { Result } from "effect";
import { ArrowLeftIcon } from "lucide-react";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  FormDownloadError,
  registrationFormLoader,
  waitlistFormLoader,
} from "@/features/public-event/registration-form-loaders";
import type { FormLoader } from "@/features/public-event/registration-form-loaders";
import type { RegistrationForm as LoadedRegistrationForm } from "@/features/registration/registration-form";
import type { WaitlistForm as LoadedWaitlistForm } from "@/features/public-event/waitlist-form";

/**
 * Renders the shape of a form while its code downloads, with a Back button where the form has one.
 * With a Back button it can take focus, so opening the form announces its heading and that it is loading.
 */
function FormOutline({
  heading,
  onBack,
}: {
  heading: string;
  onBack?: MouseEventHandler<HTMLButtonElement>;
}) {
  const headingId = useId();
  const loadingId = useId();

  return (
    <section
      aria-labelledby={headingId}
      aria-describedby={loadingId}
      tabIndex={onBack ? -1 : undefined}
      className="outline-none"
    >
      <Stack gap={onBack ? 6 : 4}>
        <Row>
          {onBack ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="-ms-2"
              aria-label="Back"
              onClick={onBack}
            >
              <ArrowLeftIcon />
            </Button>
          ) : null}
          <Text variant="subheading" as="h2" id={headingId} className="me-auto">
            {heading}
          </Text>
          <Spinner aria-hidden className="size-4 text-muted-foreground" />
          <span id={loadingId} className="sr-only">
            Loading the form
          </span>
        </Row>
        <Stack gap={4}>
          <FieldOutline />
          <FieldOutline />
        </Stack>
        <Stack gap={onBack ? 3 : 4}>
          <SlowDownloadHint />
          <Skeleton className="h-10 rounded-lg sm:h-9" />
        </Stack>
      </Stack>
    </section>
  );
}

const SLOW_DOWNLOAD_MS = 5000;

/** Says that a download is taking long, in space the outline already reserves for the spam check. */
function SlowDownloadHint() {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_DOWNLOAD_MS);

    return () => clearTimeout(timer);
  }, []);

  return (
    <output className="block min-h-[70px] content-center text-sm text-muted-foreground">
      {slow
        ? "The form is taking a while to load. Check your connection, or reload the page."
        : null}
    </output>
  );
}

function FieldOutline() {
  return (
    <Stack gap={2}>
      <Skeleton className="h-4.5 w-20 sm:h-4" />
      <Skeleton className="h-9 rounded-lg sm:h-8" />
    </Stack>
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
        <Row gap={1}>
          <Button size="sm" variant="outline" onClick={offerReload ? reloadPage : reset}>
            {offerReload ? "Reload page" : "Try again"}
          </Button>
          {onBack ? (
            <Button size="sm" variant="ghost" onClick={onBack}>
              Back
            </Button>
          ) : null}
        </Row>
      </AlertDescription>
      {onShown ? <OnShown onShown={onShown} /> : null}
    </Alert>
  );
}

function OnShown({ onShown }: { onShown: () => void }) {
  const shown = useEffectEvent(onShown);

  useEffect(() => shown(), []);

  return null;
}

type DownloadedFormProps<P extends object> = {
  loader: FormLoader<P>;
  formProps: P;
  /** Shown while the form downloads. */
  outline: ReactNode;
  onShown?: () => void;
};

/**
 * Renders the outline, then the form as soon as it has downloaded. It doesn't use `React.lazy`, because
 * React keeps a Suspense fallback on screen for at least 300 ms, even when the form arrives sooner.
 *
 * @throws {FormDownloadError} When the download fails, for the error boundary in `LazyForm`.
 */
function DownloadedForm<P extends object>({
  loader,
  formProps,
  outline,
  onShown,
}: DownloadedFormProps<P>) {
  const [Form, setForm] = useState(loader.loaded);
  const [error, setError] = useState<FormDownloadError>();

  useEffect(() => {
    void loader.load().then(
      Result.match({
        onSuccess: (form) => setForm(() => form),
        onFailure: setError,
      }),
    );
  }, [loader]);

  if (error) throw error;

  return (
    <>
      {Form ? <Form {...formProps} /> : outline}
      {onShown ? <OnShown key={Form ? "form" : "outline"} onShown={onShown} /> : null}
    </>
  );
}

/**
 * Renders the loader's form, with its outline while it downloads and an error with a retry button
 * if the download fails. A form that has already downloaded renders at once.
 */
function LazyForm<P extends object>({
  onBack,
  ...props
}: DownloadedFormProps<P> & { onBack?: MouseEventHandler<HTMLButtonElement> }) {
  const { onShown } = props;
  const [failedDownloads, setFailedDownloads] = useState(0);

  const downloadState = useMemo(
    () => ({ failedDownloads, onShown, onBack }),
    [failedDownloads, onShown, onBack],
  );

  return (
    <FormDownloadContext value={downloadState}>
      <CatchBoundary
        getResetKey={() => 0}
        onCatch={(error) => {
          if (error instanceof FormDownloadError) setFailedDownloads((count) => count + 1);
        }}
        errorComponent={FormDownloadFailed}
      >
        <DownloadedForm {...props} />
      </CatchBoundary>
    </FormDownloadContext>
  );
}

/**
 * Renders the Registration form, downloaded on first render unless `preloadRegistrationForm` got it first.
 * `onShown` runs each time the outline, the form or an error comes on screen.
 */
export function LazyRegistrationForm({
  onShown,
  ...props
}: ComponentProps<typeof LoadedRegistrationForm> & { onShown?: () => void }) {
  return (
    <LazyForm
      loader={registrationFormLoader}
      formProps={props}
      outline={<FormOutline heading="Register" onBack={props.onBack} />}
      onShown={onShown}
      onBack={props.onBack}
    />
  );
}

/**
 * Renders the Waitlist form. The server renders its outline, because the form can't be used until its
 * code has downloaded.
 */
export function LazyWaitlistForm(props: ComponentProps<typeof LoadedWaitlistForm>) {
  return (
    <LazyForm
      loader={waitlistFormLoader}
      formProps={props}
      outline={<FormOutline heading="Join the waitlist" />}
    />
  );
}
