import {
  breadcrumbsIntegration,
  browserApiErrorsIntegration,
  dedupeIntegration,
  eventFiltersIntegration,
  functionToStringIntegration,
  globalHandlersIntegration,
  httpContextIntegration,
  init,
  linkedErrorsIntegration,
} from "@sentry/react";
import { prepareErrorEvent, scrubBreadcrumb } from "@/lib/error-scrub";

export { captureException } from "@sentry/react";

/** Initialises the `@sentry/react` client with user info, cookies, bodies, and query parameters off, request headers limited to `user-agent` and `referer`, minimal integrations, event scrubbing, and breadcrumb scrubbing. */
export function initSentry(dsn: string, release: string | undefined): void {
  init({
    dsn,
    release,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: { allow: ["user-agent", "referer"] }, response: false },
      httpBodies: [],
      urlQueryParams: false,
    },
    defaultIntegrations: false,
    integrations: [
      eventFiltersIntegration(),
      functionToStringIntegration(),
      browserApiErrorsIntegration(),
      breadcrumbsIntegration({ dom: false }),
      globalHandlersIntegration(),
      linkedErrorsIntegration(),
      dedupeIntegration(),
      httpContextIntegration(),
    ],
    beforeSend: (event, hint) => prepareErrorEvent(event, hint.originalException),
    beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb),
  });
}
