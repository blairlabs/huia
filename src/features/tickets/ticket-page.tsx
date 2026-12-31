import { Suspense, use, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, notFound } from "@tanstack/react-router";
import { useAction } from "convex/react";
import { Result } from "effect";
import { useQuery } from "@tanstack/react-query";
import type { FunctionReturnType } from "convex/server";
import { EllipsisIcon, MailIcon, ReceiptIcon } from "lucide-react";
import { openUrlInClickTab } from "@/lib/open-click-tab";
import { showOpenClickTabFailure } from "@/lib/open-click-tab-feedback";
import { runClientEffect } from "@/lib/run-client-effect";
import { toastError } from "@/lib/toast";
import { useSendAttemptId } from "@/lib/use-send-attempt-id";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { toastManager } from "@/components/ui/toast";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardPanel } from "@/components/ui/card";
import {
  Menu,
  MenuItem,
  MenuLinkItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { Container, Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { CheckBadge } from "@/components/check-badge";
import { QRCode } from "@/components/qr-code";
import { TiltCard } from "@/components/tilt-card";
import { OrganizationFollow } from "@/components/public/organization-links";
import { PublicBreadcrumb } from "@/components/public/public-breadcrumbs";
import { PublicCoverLayout } from "@/components/public/public-cover-layout";
import { TicketSkeleton } from "@/components/public/public-page-skeletons";
import { formatDateTime, formatEventDates } from "@/lib/format";
import { AddToCalendarMenu } from "@/components/add-to-calendar-menu";
import { ticketCalendarUid } from "@/shared/event-ics";
import {
  CHECK_IN_SCAN_MS,
  finishCheckInScan,
  initialCheckInScan,
  observeCheckIn,
} from "@/features/tickets/check-in-scan";
import type { CheckInScan } from "@/features/tickets/check-in-scan";
import { initialRollingQrState } from "@/features/tickets/rolling-qr";
import type { RollingQrState } from "@/features/tickets/rolling-qr";
import { refreshRollingQr } from "@/features/tickets/rolling-qr-loader";
import { usePageRollingQr } from "@/features/tickets/use-page-rolling-qr";
import type { PageRollingQr } from "@/features/tickets/use-page-rolling-qr";
import { ticketByAccessTokenQuery } from "@/features/tickets/queries";
import { confirmationResendNotice } from "@/features/tickets/confirmation-resend";

type TicketData = NonNullable<FunctionReturnType<typeof api.tickets.getByAccessToken>>;

type TicketPageProps = {
  token: string;
  pageQr: PageRollingQr;
};

const QR_SIZE = 208;

function RollingQrPlaceholder({ retrying }: { retrying: boolean }) {
  return (
    <Stack gap={2} className="items-center">
      <Skeleton className="size-[208px] rounded-xl" />
      {retrying ? <Text variant="muted">Could not refresh QR code. Retrying...</Text> : null}
    </Stack>
  );
}

function TicketQrCode({ payload }: { payload: string }) {
  return (
    <QRCode
      aria-label="Ticket QR code"
      value={payload}
      fallback={<RollingQrPlaceholder retrying />}
      size={QR_SIZE}
      fgColor="var(--qr-ink)"
      bgColor="var(--qr-paper)"
    />
  );
}

/**
 * Shows the code streamed with the page over its placeholder, until a scan would refuse it. A CSS
 * animation hides it, which counts from when the browser received the code: it needs neither a
 * correct clock nor the page's JavaScript.
 */
function StreamedQrCode({
  pageQr,
  placeholder,
}: {
  pageQr: NonNullable<PageRollingQr>;
  placeholder: ReactNode;
}) {
  const qr = use(pageQr);

  if (qr === undefined) return placeholder;

  return (
    <div className="grid *:[grid-area:1/1]">
      {placeholder}
      <div className="streamed-qr" style={{ animationDelay: `${qr.scannableForMs}ms` }}>
        <TicketQrCode payload={qr.payload} />
      </div>
    </div>
  );
}

/** Shows the Ticket's Rolling QR code and keeps it fresh. Until the browser has issued its first code, it shows the one streamed with the page. */
function RollingTicketQr({ accessToken, pageQr }: { accessToken: string; pageQr: PageRollingQr }) {
  const { firstQr, dropFirstQr } = usePageRollingQr(pageQr);
  const issueRollingQrPayload = useAction(api.ticketActions.issueRollingQrPayload);
  const [qr, setQr] = useState<RollingQrState>(initialRollingQrState);

  useEffect(() => {
    const controller = new AbortController();

    void runClientEffect(
      refreshRollingQr(
        async () => await issueRollingQrPayload({ accessToken }),
        (next) => {
          dropFirstQr();
          setQr(next);
        },
        controller.signal,
      ),
    );

    return () => controller.abort();
  }, [accessToken, issueRollingQrPayload, dropFirstQr]);

  if (qr.kind === "ready") return <TicketQrCode payload={qr.payload} />;

  if (firstQr) {
    const placeholder = <RollingQrPlaceholder retrying={false} />;

    return (
      <Suspense fallback={placeholder}>
        <StreamedQrCode pageQr={firstQr} placeholder={placeholder} />
      </Suspense>
    );
  }

  return <RollingQrPlaceholder retrying={qr.kind === "refresh-error-retrying"} />;
}

function useCheckInScan(checkedInAt: number | null): CheckInScan {
  const [stored, setStored] = useState(() => initialCheckInScan(checkedInAt));
  const scan = observeCheckIn(stored, checkedInAt);

  if (scan !== stored) setStored(scan);

  useEffect(() => {
    if (!scan.scanning) return;

    const timer = window.setTimeout(() => setStored(finishCheckInScan), CHECK_IN_SCAN_MS);

    return () => window.clearTimeout(timer);
  }, [scan.scanning]);

  return scan;
}

function TicketCode({
  accessToken,
  pageQr,
  checkedInAt,
  timeZone,
}: {
  accessToken: string;
  pageQr: PageRollingQr;
  checkedInAt: number | null;
  timeZone: string;
}) {
  const scan = useCheckInScan(checkedInAt);
  const isCheckedIn = checkedInAt !== null;
  const showCode = !isCheckedIn || scan.scanning;

  return (
    <div
      className="ticket-scan relative grid place-items-center overflow-hidden rounded-2xl"
      data-checked-in={isCheckedIn || undefined}
      data-animate={scan.scanning || undefined}
    >
      <div
        aria-hidden={isCheckedIn || undefined}
        className="ticket-scan-code rounded-2xl p-3 [--qr-ink:var(--foreground)] [--qr-paper:var(--card)]"
      >
        {showCode ? (
          <RollingTicketQr key={scan.qrGeneration} accessToken={accessToken} pageQr={pageQr} />
        ) : (
          <div className="size-[208px]" />
        )}
      </div>
      <div aria-hidden className="ticket-scan-beam pointer-events-none absolute inset-0">
        <div className="size-full bg-linear-to-b from-transparent via-transparent to-[color-mix(in_oklab,var(--primary)_30%,transparent)] after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary after:shadow-[0_0_12px_var(--primary)]" />
      </div>
      <div aria-hidden className="ticket-scan-done absolute inset-0 grid place-items-center">
        {checkedInAt === null ? null : (
          <Stack gap={3} className="items-center">
            <CheckBadge className="size-20" animate={scan.scanning} />
            <Stack gap={0} className="items-center">
              <Text variant="subheading" as="span">
                Checked in
              </Text>
              <Text variant="muted" className="tabular-nums">
                {formatDateTime(checkedInAt, timeZone)}
              </Text>
            </Stack>
          </Stack>
        )}
      </div>
      <output className="sr-only">
        {checkedInAt === null ? "" : `Checked in at ${formatDateTime(checkedInAt, timeZone)}`}
      </output>
    </div>
  );
}

function TicketMenu({ token, data }: { token: string; data: TicketData }) {
  const resendConfirmation = useAction(api.ticketActions.resendConfirmation);
  const resendAttempt = useSendAttemptId();
  const receiptUrlForTicket = useAction(api.checkouts.receipts.receiptUrlForTicket);
  const [resending, setResending] = useState(false);
  const [openingReceipt, setOpeningReceipt] = useState(false);
  const { slug } = data.event;

  async function handleResend() {
    setResending(true);

    const toastId = toastManager.add({
      title: "Emailing your ticket…",
      type: "loading",
      timeout: 0,
    });

    try {
      const result = await resendConfirmation({
        accessToken: token,
        requestId: resendAttempt.begin(token),
      });

      resendAttempt.succeeded();
      const notice = confirmationResendNotice(result, data.registration.attendeeEmail);

      toastManager.update(toastId, { title: notice.message, type: notice.kind, timeout: 5_000 });
    } catch (cause) {
      toastManager.close(toastId);
      toastError(cause, "Could not email your ticket. Try again.");
    } finally {
      setResending(false);
    }
  }

  async function handleOpenReceipt() {
    setOpeningReceipt(true);

    try {
      const opened = await openUrlInClickTab(
        async () => await receiptUrlForTicket({ accessToken: token }),
      );

      if (Result.isFailure(opened)) {
        showOpenClickTabFailure(opened.failure, {
          unavailable: "The receipt link is unavailable. Contact the organisation.",
          fallback: "Could not open the payment receipt",
        });
      }
    } catch (cause) {
      toastError(cause, "Could not open the payment receipt");
    } finally {
      setOpeningReceipt(false);
    }
  }

  return (
    <Menu>
      <MenuTrigger
        render={<Button variant="outline" size="icon-lg" aria-label="More ticket options" />}
      >
        <EllipsisIcon aria-hidden />
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuItem disabled={resending} onClick={() => void handleResend()}>
          <MailIcon aria-hidden />
          Email me my ticket again
        </MenuItem>
        {data.hasPaymentReceipt ? (
          <MenuItem disabled={openingReceipt} onClick={() => void handleOpenReceipt()}>
            <ReceiptIcon aria-hidden />
            View payment receipt
          </MenuItem>
        ) : null}
        {slug === null ? null : (
          <>
            <MenuSeparator />
            <MenuLinkItem render={<Link to="/events/$event" params={{ event: slug }} />}>
              View event page
            </MenuLinkItem>
          </>
        )}
      </MenuPopup>
    </Menu>
  );
}

function TicketView({ token, data, pageQr }: TicketPageProps & { data: TicketData }) {
  const { registration, event, org, checkedInAt } = data;

  return (
    <PublicCoverLayout breadcrumb={<PublicBreadcrumb org={org} event={event} page="Your ticket" />}>
      <Container size="md" className="pt-10 pb-24 sm:pt-16">
        <Stack gap={6}>
          <div className="public-enter">
            <TiltCard className="light rounded-2xl">
              <Card>
                <CardPanel className="py-8">
                  <Stack gap={6} className="items-center text-center">
                    <Stack gap={1} className="items-center">
                      <Text variant="title" className="text-balance">
                        {event.name}
                      </Text>
                      <Text variant="muted">{formatEventDates(event, org.timeZone)}</Text>
                      {event.location ? <Text variant="muted">{event.location}</Text> : null}
                    </Stack>

                    {data.restriction ? (
                      <Stack gap={2} className="items-center">
                        <Text variant="subheading">
                          {data.restriction === "void" ? "Ticket void" : "Ticket suspended"}
                        </Text>
                        <Text variant="muted">
                          {data.restriction === "void"
                            ? "This ticket no longer permits entry. Contact the organisation with any questions."
                            : "Entry is suspended because your payment is disputed. Contact the organisation with any questions."}
                        </Text>
                        {checkedInAt === null ? null : (
                          <Text variant="muted">
                            Checked in at {formatDateTime(checkedInAt, org.timeZone)}
                          </Text>
                        )}
                      </Stack>
                    ) : (
                      <TicketCode
                        accessToken={token}
                        pageQr={pageQr}
                        checkedInAt={checkedInAt}
                        timeZone={org.timeZone}
                      />
                    )}

                    {data.restriction ? null : (
                      <Text variant="caption" className="-mt-2 text-pretty">
                        {checkedInAt === null
                          ? "Show this code at the door to check in."
                          : "Enjoy the event."}
                      </Text>
                    )}

                    <Stack gap={0} className="items-center">
                      <span className="font-medium">{registration.attendeeName}</span>
                      <Text variant="muted">{registration.attendeeEmail}</Text>
                    </Stack>
                  </Stack>
                </CardPanel>
              </Card>
            </TiltCard>
          </div>

          <Row gap={2} className="public-enter justify-end [--enter-delay:60ms]">
            <AddToCalendarMenu
              uid={ticketCalendarUid(token)}
              icsPath={`/t/${token}`}
              linkPath={event.slug === null ? null : `/events/${event.slug}`}
              event={event}
              timeZone={org.timeZone}
              className="flex-1"
            />
            <TicketMenu token={token} data={data} />
          </Row>

          <OrganizationFollow
            org={org}
            title="Follow for event updates"
            className="public-enter px-1 [--enter-delay:120ms]"
          />
        </Stack>
      </Container>
    </PublicCoverLayout>
  );
}

/**
 * Renders the private Ticket page at `/t/$token`, showing a skeleton while loading and the router's
 * not-found when the token does not resolve. `pageQr` is the first Rolling QR code, streamed by a
 * server render.
 */
export function TicketPage({ token, pageQr }: TicketPageProps) {
  const { data } = useQuery(ticketByAccessTokenQuery(token));

  if (data === undefined) return <TicketSkeleton />;

  if (data === null) throw notFound();

  return <TicketView token={token} data={data} pageQr={pageQr} />;
}
