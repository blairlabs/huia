/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as analytics from "../analytics.js";
import type * as checkouts from "../checkouts.js";
import type * as checkoutsActions from "../checkoutsActions.js";
import type * as communications from "../communications.js";
import type * as communicationsDispatch from "../communicationsDispatch.js";
import type * as communicationsSend from "../communicationsSend.js";
import type * as crons from "../crons.js";
import type * as devOutbox from "../devOutbox.js";
import type * as devSeed from "../devSeed.js";
import type * as discountCodes from "../discountCodes.js";
import type * as emailData from "../emailData.js";
import type * as emails from "../emails.js";
import type * as emails_broadcast from "../emails/broadcast.js";
import type * as emails_confirmation from "../emails/confirmation.js";
import type * as emails_waitlistOpen from "../emails/waitlistOpen.js";
import type * as events from "../events.js";
import type * as geocoding from "../geocoding.js";
import type * as http from "../http.js";
import type * as lib_appUrl from "../lib/appUrl.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_batch from "../lib/batch.js";
import type * as lib_capacity from "../lib/capacity.js";
import type * as lib_checkIn from "../lib/checkIn.js";
import type * as lib_devSeedEvents from "../lib/devSeedEvents.js";
import type * as lib_devSeedFixtures from "../lib/devSeedFixtures.js";
import type * as lib_devSeedImages from "../lib/devSeedImages.js";
import type * as lib_devSeedPeople from "../lib/devSeedPeople.js";
import type * as lib_email from "../lib/email.js";
import type * as lib_emulatorUrl from "../lib/emulatorUrl.js";
import type * as lib_events from "../lib/events.js";
import type * as lib_geo from "../lib/geo.js";
import type * as lib_images from "../lib/images.js";
import type * as lib_localMode from "../lib/localMode.js";
import type * as lib_memberships from "../lib/memberships.js";
import type * as lib_notificationChannels from "../lib/notificationChannels.js";
import type * as lib_notificationConnection from "../lib/notificationConnection.js";
import type * as lib_notificationDelivery from "../lib/notificationDelivery.js";
import type * as lib_notificationEventSummary from "../lib/notificationEventSummary.js";
import type * as lib_notificationHttp from "../lib/notificationHttp.js";
import type * as lib_notificationLimits from "../lib/notificationLimits.js";
import type * as lib_notificationMessage from "../lib/notificationMessage.js";
import type * as lib_notificationTriggers from "../lib/notificationTriggers.js";
import type * as lib_orgOverview from "../lib/orgOverview.js";
import type * as lib_participantFieldAnswerCounts from "../lib/participantFieldAnswerCounts.js";
import type * as lib_participantFields from "../lib/participantFields.js";
import type * as lib_registrations from "../lib/registrations.js";
import type * as lib_resend from "../lib/resend.js";
import type * as lib_slug from "../lib/slug.js";
import type * as lib_storageReferences from "../lib/storageReferences.js";
import type * as lib_stripe from "../lib/stripe.js";
import type * as lib_stripeApiVersion from "../lib/stripeApiVersion.js";
import type * as lib_tokens from "../lib/tokens.js";
import type * as lib_totp from "../lib/totp.js";
import type * as lib_totpConstants from "../lib/totpConstants.js";
import type * as lib_users from "../lib/users.js";
import type * as lib_zod_mutations from "../lib/zod_mutations.js";
import type * as memberships from "../memberships.js";
import type * as notifications from "../notifications.js";
import type * as organizations from "../organizations.js";
import type * as participantFields from "../participantFields.js";
import type * as printables from "../printables.js";
import type * as registrations from "../registrations.js";
import type * as stripe from "../stripe.js";
import type * as test_lecternFixtures from "../test/lecternFixtures.js";
import type * as tickets from "../tickets.js";
import type * as uploads from "../uploads.js";
import type * as users from "../users.js";
import type * as waitlist from "../waitlist.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  analytics: typeof analytics;
  checkouts: typeof checkouts;
  checkoutsActions: typeof checkoutsActions;
  communications: typeof communications;
  communicationsDispatch: typeof communicationsDispatch;
  communicationsSend: typeof communicationsSend;
  crons: typeof crons;
  devOutbox: typeof devOutbox;
  devSeed: typeof devSeed;
  discountCodes: typeof discountCodes;
  emailData: typeof emailData;
  emails: typeof emails;
  "emails/broadcast": typeof emails_broadcast;
  "emails/confirmation": typeof emails_confirmation;
  "emails/waitlistOpen": typeof emails_waitlistOpen;
  events: typeof events;
  geocoding: typeof geocoding;
  http: typeof http;
  "lib/appUrl": typeof lib_appUrl;
  "lib/auth": typeof lib_auth;
  "lib/batch": typeof lib_batch;
  "lib/capacity": typeof lib_capacity;
  "lib/checkIn": typeof lib_checkIn;
  "lib/devSeedEvents": typeof lib_devSeedEvents;
  "lib/devSeedFixtures": typeof lib_devSeedFixtures;
  "lib/devSeedImages": typeof lib_devSeedImages;
  "lib/devSeedPeople": typeof lib_devSeedPeople;
  "lib/email": typeof lib_email;
  "lib/emulatorUrl": typeof lib_emulatorUrl;
  "lib/events": typeof lib_events;
  "lib/geo": typeof lib_geo;
  "lib/images": typeof lib_images;
  "lib/localMode": typeof lib_localMode;
  "lib/memberships": typeof lib_memberships;
  "lib/notificationChannels": typeof lib_notificationChannels;
  "lib/notificationConnection": typeof lib_notificationConnection;
  "lib/notificationDelivery": typeof lib_notificationDelivery;
  "lib/notificationEventSummary": typeof lib_notificationEventSummary;
  "lib/notificationHttp": typeof lib_notificationHttp;
  "lib/notificationLimits": typeof lib_notificationLimits;
  "lib/notificationMessage": typeof lib_notificationMessage;
  "lib/notificationTriggers": typeof lib_notificationTriggers;
  "lib/orgOverview": typeof lib_orgOverview;
  "lib/participantFieldAnswerCounts": typeof lib_participantFieldAnswerCounts;
  "lib/participantFields": typeof lib_participantFields;
  "lib/registrations": typeof lib_registrations;
  "lib/resend": typeof lib_resend;
  "lib/slug": typeof lib_slug;
  "lib/storageReferences": typeof lib_storageReferences;
  "lib/stripe": typeof lib_stripe;
  "lib/stripeApiVersion": typeof lib_stripeApiVersion;
  "lib/tokens": typeof lib_tokens;
  "lib/totp": typeof lib_totp;
  "lib/totpConstants": typeof lib_totpConstants;
  "lib/users": typeof lib_users;
  "lib/zod_mutations": typeof lib_zod_mutations;
  memberships: typeof memberships;
  notifications: typeof notifications;
  organizations: typeof organizations;
  participantFields: typeof participantFields;
  printables: typeof printables;
  registrations: typeof registrations;
  stripe: typeof stripe;
  "test/lecternFixtures": typeof test_lecternFixtures;
  tickets: typeof tickets;
  uploads: typeof uploads;
  users: typeof users;
  waitlist: typeof waitlist;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  resend: import("@convex-dev/resend/_generated/component.js").ComponentApi<"resend">;
};
