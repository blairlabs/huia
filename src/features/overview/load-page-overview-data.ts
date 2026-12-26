import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { Cause, Data, Effect, Redacted, Result } from "effect";
import { api } from "@/convex/_generated/api";
import type { PageOverviewData, PageUser } from "@/features/overview/use-page-overview-data";
import { quietConvexHttpClient } from "@/lib/server-convex-client";
import { serverErrorFields, writeServerLog } from "@/lib/server-log";
import { casesHandled } from "@/shared/defects";
import { accessHasPermission } from "@/shared/permissions";
import { todayInTimeZone } from "@/shared/time-zone";

/** Longest the overview page's answer stays open for its data once the page has its Convex token. */
const PAGE_DATA_DEADLINE = "2 seconds";

/** Failure when Convex does not answer one of the overview page's queries: `Refused` for a person without Access, and `Unavailable` for a rejected token or any other failed request. */
class PageOverviewDataError extends Data.TaggedError("PageOverviewDataError")<{
  readonly operation: "loadPageOverviewData";
  readonly reason: "Refused" | "Unavailable";
  readonly message: string;
  readonly cause: unknown;
}> {}

function pageOverviewDataError(cause: unknown): PageOverviewDataError {
  const operation = "loadPageOverviewData";

  if (cause instanceof ConvexError) {
    return new PageOverviewDataError({
      operation,
      reason: "Refused",
      message: "Convex refused an overview query because the person has no Access.",
      cause,
    });
  }

  return new PageOverviewDataError({
    operation,
    reason: "Unavailable",
    message:
      "Convex did not answer an overview query. Check that the deployment is running, and its logs.",
    cause,
  });
}

type QueryOutcome<A = unknown> = Result.Result<A, PageOverviewDataError>;

function beforeDeadline<A>(
  query: Effect.Effect<A, PageOverviewDataError>,
): Effect.Effect<QueryOutcome<A>> {
  return query.pipe(
    Effect.timeout(PAGE_DATA_DEADLINE),
    Effect.catchTag("TimeoutError", (timeout) => Effect.fail(pageOverviewDataError(timeout))),
    Effect.result,
  );
}

function logMissingData(cause: unknown): undefined {
  writeServerLog("warn", "Overview page rendered without some of its data", {
    ...serverErrorFields(cause),
    route: "/dashboard",
    operation: "loadPageOverviewData",
  });
}

/** Logs the first result that is missing for any reason but a refusal: one cause usually fails them all. */
function logFirstFailure(outcomes: QueryOutcome[]): void {
  const failure = outcomes
    .filter(Result.isFailure)
    .find(({ failure: { reason } }) => reason !== "Refused");

  if (failure) logMissingData(failure.failure);
}

/** Names every field of `T`, optional ones included, so that a field added to a query fails the type check here until someone decides whether the page's HTML should carry it. It checks one level: a nested object needs its own. */
type EveryField<T> = { [K in keyof Required<T>]: T[K] };

type Access = NonNullable<PageOverviewData["access"]>;

type Org = NonNullable<PageOverviewData["org"]>;

type OrgLink = Org["links"][number];

type ImagePreview = NonNullable<Org["iconPreview"]>;

type DailyRegistrations = NonNullable<PageOverviewData["dailyRegistrations"]>;

type RegistrationDay = DailyRegistrations["days"][number];

type WorkingSet = NonNullable<PageOverviewData["workingSet"]>;

type WorkingSetEvent = WorkingSet["events"][number];

function pageUser(user: PageUser): EveryField<PageUser> {
  return {
    _id: user._id,
    _creationTime: user._creationTime,
    email: user.email,
    name: user.name,
    nameCustomized: user.nameCustomized,
    profilePictureUrl: user.profilePictureUrl,
    avatarCustomized: user.avatarCustomized,
    updatedAt: user.updatedAt,
  };
}

function pageAccess(access: Access): Access {
  switch (access.kind) {
    case "none":
      return { kind: access.kind } satisfies EveryField<Extract<Access, { kind: "none" }>>;
    case "member":
      return { kind: access.kind, role: access.role } satisfies EveryField<
        Extract<Access, { kind: "member" }>
      >;
    default:
      return casesHandled(access);
  }
}

function pageImagePreview(preview: ImagePreview): EveryField<ImagePreview> {
  return {
    url: preview.url,
    alt: preview.alt,
    name: preview.name,
    contentType: preview.contentType,
    sizeBytes: preview.sizeBytes,
  };
}

function pageOrg(org: Org): EveryField<Org> {
  return {
    _id: org._id,
    _creationTime: org._creationTime,
    name: org.name,
    timeZone: org.timeZone,
    country: org.country,
    iconStorageId: org.iconStorageId,
    logoStorageId: org.logoStorageId,
    accentColor: org.accentColor,
    publicDescription: org.publicDescription,
    termsUrl: org.termsUrl,
    privacyUrl: org.privacyUrl,
    refundPolicyUrl: org.refundPolicyUrl,
    allowAiAssistants: org.allowAiAssistants,
    links: org.links.map(({ id, platform, url }): EveryField<OrgLink> => ({ id, platform, url })),
    updatedAt: org.updatedAt,
    iconUrl: org.iconUrl,
    logoUrl: org.logoUrl,
    iconPreview: org.iconPreview && pageImagePreview(org.iconPreview),
    logoPreview: org.logoPreview && pageImagePreview(org.logoPreview),
  };
}

function pageWorkingSet({ events, hasEvents }: WorkingSet): EveryField<WorkingSet> {
  return {
    hasEvents,
    events: events.map((event): EveryField<WorkingSetEvent> => ({
      _id: event._id,
      name: event.name,
      status: event.status,
      startDate: event.startDate,
      endDate: event.endDate,
      startTime: event.startTime,
      endTime: event.endTime,
      capacity: event.capacity,
      registeredCount: event.registeredCount,
      waitlistCount: event.waitlistCount,
      heldCount: event.heldCount,
    })),
  };
}

function pageDailyRegistrations({
  today,
  days,
}: DailyRegistrations): EveryField<DailyRegistrations> {
  return {
    today,
    days: days.map(({ day, count }): EveryField<RegistrationDay> => ({ day, count })),
  };
}

/**
 * Runs the overview page's queries for the session a page is being rendered for, so the page can
 * stream their results instead of leaving the browser to connect to Convex and ask for each.
 * Convex checks the token and the person's Access on every query, as it does for the browser. The
 * queries run side by side, so each result is sent only if the Access query's answer allows it too:
 * someone removed or given a lesser role between two queries gets nothing their new Access refuses.
 *
 * @returns A promise that never rejects: the results, `undefined` for any that
 * failed, were refused or took over two seconds, which the browser then loads itself; or `undefined`
 * without a token or any result. Missing results are logged once unless Convex refused them.
 */
export async function loadPageOverviewData(
  pendingToken: Promise<Redacted.Redacted | undefined>,
): Promise<PageOverviewData | undefined> {
  const token = await pendingToken;

  if (!token) return undefined;

  const client = quietConvexHttpClient();
  client.setAuth(Redacted.value(token));

  function load<Query extends FunctionReference<"query">>(query: Query, args: FunctionArgs<Query>) {
    return Effect.tryPromise({
      try: async (): Promise<FunctionReturnType<Query>> => await client.query(query, args),
      catch: pageOverviewDataError,
    });
  }

  return await Effect.runPromise(
    Effect.gen(function* () {
      const loadedOrg = yield* Effect.cached(load(api.organizations.get, {}));

      const loaded = yield* Effect.all(
        {
          user: beforeDeadline(load(api.users.current, {})),
          access: beforeDeadline(load(api.memberships.current, {})),
          org: beforeDeadline(loadedOrg),
          workingSet: beforeDeadline(load(api.events.queries.workingSetForOrg, {})),
          dailyRegistrations: beforeDeadline(
            Effect.flatMap(loadedOrg, ({ timeZone }) => {
              const today = todayInTimeZone(timeZone);

              return Effect.map(
                load(api.analytics.dailyRegistrationsForOrg, { today }),
                (days) => ({ today, days }),
              );
            }),
          ),
        },
        { concurrency: "unbounded" },
      );

      const outcomes: QueryOutcome[] = Object.values(loaded);
      logFirstFailure(outcomes);

      if (outcomes.every(Result.isFailure)) return undefined;

      const { user, access, org, workingSet, dailyRegistrations } = loaded;

      const person = {
        user: Result.getOrUndefined(Result.map(user, (doc) => doc && pageUser(doc))),
        access: Result.getOrUndefined(Result.map(access, pageAccess)),
      };

      if (person.access?.kind !== "member") return person;

      const canReadAllEvents =
        accessHasPermission(person.access, "events:read") &&
        accessHasPermission(person.access, "events:read-drafts");

      return {
        ...person,
        org: Result.getOrUndefined(Result.map(org, pageOrg)),
        workingSet: canReadAllEvents
          ? Result.getOrUndefined(Result.map(workingSet, pageWorkingSet))
          : undefined,
        dailyRegistrations: accessHasPermission(person.access, "analytics:read")
          ? Result.getOrUndefined(Result.map(dailyRegistrations, pageDailyRegistrations))
          : undefined,
      };
    }).pipe(Effect.catchCause((cause) => Effect.sync(() => logMissingData(Cause.squash(cause))))),
  );
}
