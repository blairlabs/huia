/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as allowlist from "../allowlist.js";
import type * as analytics from "../analytics.js";
import type * as auditLog from "../auditLog.js";
import type * as auth from "../auth.js";
import type * as authKeys from "../authKeys.js";
import type * as badges from "../badges.js";
import type * as checkouts_actions from "../checkouts/actions.js";
import type * as checkouts_disputes from "../checkouts/disputes.js";
import type * as checkouts_lifecycle from "../checkouts/lifecycle.js";
import type * as checkouts_receiptData from "../checkouts/receiptData.js";
import type * as checkouts_receipts from "../checkouts/receipts.js";
import type * as checkouts_reconciliation from "../checkouts/reconciliation.js";
import type * as checkouts_revenue from "../checkouts/revenue.js";
import type * as checkouts_seatHold from "../checkouts/seatHold.js";
import type * as checkouts_state from "../checkouts/state.js";
import type * as checkouts_stripe from "../checkouts/stripe.js";
import type * as checkouts_stripeCompletion from "../checkouts/stripeCompletion.js";
import type * as checkouts_stripeDashboard from "../checkouts/stripeDashboard.js";
import type * as checkouts_stripeRefunds from "../checkouts/stripeRefunds.js";
import type * as checkouts_stripeWebhook from "../checkouts/stripeWebhook.js";
import type * as checkouts_transitions from "../checkouts/transitions.js";
import type * as communications_campaignDispatch from "../communications/campaignDispatch.js";
import type * as communications_campaignHandOff from "../communications/campaignHandOff.js";
import type * as communications_campaignSend from "../communications/campaignSend.js";
import type * as communications_campaignState from "../communications/campaignState.js";
import type * as communications_campaigns from "../communications/campaigns.js";
import type * as communications_emailData from "../communications/emailData.js";
import type * as communications_emails from "../communications/emails.js";
import type * as communications_emails_broadcast from "../communications/emails/broadcast.js";
import type * as communications_emails_checkoutRefund from "../communications/emails/checkoutRefund.js";
import type * as communications_emails_confirmation from "../communications/emails/confirmation.js";
import type * as communications_emails_emailTheme from "../communications/emails/emailTheme.js";
import type * as communications_emails_layout from "../communications/emails/layout.js";
import type * as communications_emails_notification from "../communications/emails/notification.js";
import type * as communications_emails_ticketValidity from "../communications/emails/ticketValidity.js";
import type * as communications_emails_verificationCode from "../communications/emails/verificationCode.js";
import type * as communications_emails_waitlistOpen from "../communications/emails/waitlistOpen.js";
import type * as crons from "../crons.js";
import type * as dev_outbox from "../dev/outbox.js";
import type * as dev_seed from "../dev/seed.js";
import type * as dev_seedEvents from "../dev/seedEvents.js";
import type * as dev_seedFixtures from "../dev/seedFixtures.js";
import type * as dev_seedImages from "../dev/seedImages.js";
import type * as dev_seedPeople from "../dev/seedPeople.js";
import type * as discountCodes from "../discountCodes.js";
import type * as events_checkInSessions from "../events/checkInSessions.js";
import type * as events_edit from "../events/edit.js";
import type * as events_images from "../events/images.js";
import type * as events_lifecycle from "../events/lifecycle.js";
import type * as events_queries from "../events/queries.js";
import type * as geocoding from "../geocoding.js";
import type * as http from "../http.js";
import type * as lib_actionRuntime from "../lib/actionRuntime.js";
import type * as lib_allowlist from "../lib/allowlist.js";
import type * as lib_allowlistClient from "../lib/allowlistClient.js";
import type * as lib_altcha from "../lib/altcha.js";
import type * as lib_appUrl from "../lib/appUrl.js";
import type * as lib_auditLog from "../lib/auditLog.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_authUsers from "../lib/authUsers.js";
import type * as lib_batch from "../lib/batch.js";
import type * as lib_capacity from "../lib/capacity.js";
import type * as lib_capacityChange from "../lib/capacityChange.js";
import type * as lib_checkIn from "../lib/checkIn.js";
import type * as lib_checkInCounts from "../lib/checkInCounts.js";
import type * as lib_commitTransition from "../lib/commitTransition.js";
import type * as lib_confirmationResends from "../lib/confirmationResends.js";
import type * as lib_editedMeanwhile from "../lib/editedMeanwhile.js";
import type * as lib_emailAttachment from "../lib/emailAttachment.js";
import type * as lib_emailBrand from "../lib/emailBrand.js";
import type * as lib_emailSendSeed from "../lib/emailSendSeed.js";
import type * as lib_emailSuppressions from "../lib/emailSuppressions.js";
import type * as lib_emulatorUrl from "../lib/emulatorUrl.js";
import type * as lib_eventImages from "../lib/eventImages.js";
import type * as lib_events from "../lib/events.js";
import type * as lib_functionGuards from "../lib/functionGuards.js";
import type * as lib_functions from "../lib/functions.js";
import type * as lib_geo from "../lib/geo.js";
import type * as lib_images from "../lib/images.js";
import type * as lib_importEmailPacing from "../lib/importEmailPacing.js";
import type * as lib_jwks from "../lib/jwks.js";
import type * as lib_localMode from "../lib/localMode.js";
import type * as lib_log from "../lib/log.js";
import type * as lib_manualEmails from "../lib/manualEmails.js";
import type * as lib_mcpSigningKeys from "../lib/mcpSigningKeys.js";
import type * as lib_memberships from "../lib/memberships.js";
import type * as lib_oauthClientMetadata from "../lib/oauthClientMetadata.js";
import type * as lib_oidc from "../lib/oidc.js";
import type * as lib_orgOverview from "../lib/orgOverview.js";
import type * as lib_outboundHttp from "../lib/outboundHttp.js";
import type * as lib_outboundUserAgent from "../lib/outboundUserAgent.js";
import type * as lib_participantFieldAnswerCounts from "../lib/participantFieldAnswerCounts.js";
import type * as lib_participantFields from "../lib/participantFields.js";
import type * as lib_placeSearch from "../lib/placeSearch.js";
import type * as lib_protectedFetch from "../lib/protectedFetch.js";
import type * as lib_protectedFetchAddress from "../lib/protectedFetchAddress.js";
import type * as lib_protectedHttpsTransport from "../lib/protectedHttpsTransport.js";
import type * as lib_protectedImageFetch from "../lib/protectedImageFetch.js";
import type * as lib_publicSubmissions from "../lib/publicSubmissions.js";
import type * as lib_receiptLookup from "../lib/receiptLookup.js";
import type * as lib_registrationCounts from "../lib/registrationCounts.js";
import type * as lib_registrationDays from "../lib/registrationDays.js";
import type * as lib_registrations from "../lib/registrations.js";
import type * as lib_reorder from "../lib/reorder.js";
import type * as lib_resend from "../lib/resend.js";
import type * as lib_resendApi from "../lib/resendApi.js";
import type * as lib_resendErrors from "../lib/resendErrors.js";
import type * as lib_sha256 from "../lib/sha256.js";
import type * as lib_slug from "../lib/slug.js";
import type * as lib_storageReferences from "../lib/storageReferences.js";
import type * as lib_stripeApiVersion from "../lib/stripeApiVersion.js";
import type * as lib_tablePages from "../lib/tablePages.js";
import type * as lib_totp from "../lib/totp.js";
import type * as lib_users from "../lib/users.js";
import type * as lib_verificationCodeRequests from "../lib/verificationCodeRequests.js";
import type * as lib_verificationCodes from "../lib/verificationCodes.js";
import type * as lib_waitlistEmails from "../lib/waitlistEmails.js";
import type * as lib_writeConflicts from "../lib/writeConflicts.js";
import type * as lib_zodMutations from "../lib/zodMutations.js";
import type * as mcp from "../mcp.js";
import type * as mcpImageFetch from "../mcpImageFetch.js";
import type * as mcpImages from "../mcpImages.js";
import type * as memberships from "../memberships.js";
import type * as notifications_checkInNotification from "../notifications/checkInNotification.js";
import type * as notifications_delivery from "../notifications/delivery.js";
import type * as notifications_emailDelivery from "../notifications/emailDelivery.js";
import type * as notifications_emailSend from "../notifications/emailSend.js";
import type * as notifications_emailVerification from "../notifications/emailVerification.js";
import type * as notifications_manage from "../notifications/manage.js";
import type * as notifications_notificationConnection from "../notifications/notificationConnection.js";
import type * as notifications_notificationDelivery from "../notifications/notificationDelivery.js";
import type * as notifications_notificationError from "../notifications/notificationError.js";
import type * as notifications_notificationEventSummary from "../notifications/notificationEventSummary.js";
import type * as notifications_notificationHttp from "../notifications/notificationHttp.js";
import type * as notifications_notificationLimits from "../notifications/notificationLimits.js";
import type * as notifications_notificationMessage from "../notifications/notificationMessage.js";
import type * as notifications_notificationTriggers from "../notifications/notificationTriggers.js";
import type * as notifications_registrationNotification from "../notifications/registrationNotification.js";
import type * as notifications_targets from "../notifications/targets.js";
import type * as oauthClientMetadata from "../oauthClientMetadata.js";
import type * as oauthGrants from "../oauthGrants.js";
import type * as organizations from "../organizations.js";
import type * as participantFields from "../participantFields.js";
import type * as payments from "../payments.js";
import type * as registrations from "../registrations.js";
import type * as setup from "../setup.js";
import type * as tables_auditLog from "../tables/auditLog.js";
import type * as tables_badges from "../tables/badges.js";
import type * as tables_checkouts from "../tables/checkouts.js";
import type * as tables_communications from "../tables/communications.js";
import type * as tables_dev from "../tables/dev.js";
import type * as tables_events from "../tables/events.js";
import type * as tables_identity from "../tables/identity.js";
import type * as tables_notifications from "../tables/notifications.js";
import type * as tables_uploads from "../tables/uploads.js";
import type * as tables_verification from "../tables/verification.js";
import type * as ticketActions from "../ticketActions.js";
import type * as tickets from "../tickets.js";
import type * as uploads from "../uploads.js";
import type * as users from "../users.js";
import type * as verificationCodeEmail from "../verificationCodeEmail.js";
import type * as verificationCodes from "../verificationCodes.js";
import type * as waitlist from "../waitlist.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  allowlist: typeof allowlist;
  analytics: typeof analytics;
  auditLog: typeof auditLog;
  auth: typeof auth;
  authKeys: typeof authKeys;
  badges: typeof badges;
  "checkouts/actions": typeof checkouts_actions;
  "checkouts/disputes": typeof checkouts_disputes;
  "checkouts/lifecycle": typeof checkouts_lifecycle;
  "checkouts/receiptData": typeof checkouts_receiptData;
  "checkouts/receipts": typeof checkouts_receipts;
  "checkouts/reconciliation": typeof checkouts_reconciliation;
  "checkouts/revenue": typeof checkouts_revenue;
  "checkouts/seatHold": typeof checkouts_seatHold;
  "checkouts/state": typeof checkouts_state;
  "checkouts/stripe": typeof checkouts_stripe;
  "checkouts/stripeCompletion": typeof checkouts_stripeCompletion;
  "checkouts/stripeDashboard": typeof checkouts_stripeDashboard;
  "checkouts/stripeRefunds": typeof checkouts_stripeRefunds;
  "checkouts/stripeWebhook": typeof checkouts_stripeWebhook;
  "checkouts/transitions": typeof checkouts_transitions;
  "communications/campaignDispatch": typeof communications_campaignDispatch;
  "communications/campaignHandOff": typeof communications_campaignHandOff;
  "communications/campaignSend": typeof communications_campaignSend;
  "communications/campaignState": typeof communications_campaignState;
  "communications/campaigns": typeof communications_campaigns;
  "communications/emailData": typeof communications_emailData;
  "communications/emails": typeof communications_emails;
  "communications/emails/broadcast": typeof communications_emails_broadcast;
  "communications/emails/checkoutRefund": typeof communications_emails_checkoutRefund;
  "communications/emails/confirmation": typeof communications_emails_confirmation;
  "communications/emails/emailTheme": typeof communications_emails_emailTheme;
  "communications/emails/layout": typeof communications_emails_layout;
  "communications/emails/notification": typeof communications_emails_notification;
  "communications/emails/ticketValidity": typeof communications_emails_ticketValidity;
  "communications/emails/verificationCode": typeof communications_emails_verificationCode;
  "communications/emails/waitlistOpen": typeof communications_emails_waitlistOpen;
  crons: typeof crons;
  "dev/outbox": typeof dev_outbox;
  "dev/seed": typeof dev_seed;
  "dev/seedEvents": typeof dev_seedEvents;
  "dev/seedFixtures": typeof dev_seedFixtures;
  "dev/seedImages": typeof dev_seedImages;
  "dev/seedPeople": typeof dev_seedPeople;
  discountCodes: typeof discountCodes;
  "events/checkInSessions": typeof events_checkInSessions;
  "events/edit": typeof events_edit;
  "events/images": typeof events_images;
  "events/lifecycle": typeof events_lifecycle;
  "events/queries": typeof events_queries;
  geocoding: typeof geocoding;
  http: typeof http;
  "lib/actionRuntime": typeof lib_actionRuntime;
  "lib/allowlist": typeof lib_allowlist;
  "lib/allowlistClient": typeof lib_allowlistClient;
  "lib/altcha": typeof lib_altcha;
  "lib/appUrl": typeof lib_appUrl;
  "lib/auditLog": typeof lib_auditLog;
  "lib/auth": typeof lib_auth;
  "lib/authUsers": typeof lib_authUsers;
  "lib/batch": typeof lib_batch;
  "lib/capacity": typeof lib_capacity;
  "lib/capacityChange": typeof lib_capacityChange;
  "lib/checkIn": typeof lib_checkIn;
  "lib/checkInCounts": typeof lib_checkInCounts;
  "lib/commitTransition": typeof lib_commitTransition;
  "lib/confirmationResends": typeof lib_confirmationResends;
  "lib/editedMeanwhile": typeof lib_editedMeanwhile;
  "lib/emailAttachment": typeof lib_emailAttachment;
  "lib/emailBrand": typeof lib_emailBrand;
  "lib/emailSendSeed": typeof lib_emailSendSeed;
  "lib/emailSuppressions": typeof lib_emailSuppressions;
  "lib/emulatorUrl": typeof lib_emulatorUrl;
  "lib/eventImages": typeof lib_eventImages;
  "lib/events": typeof lib_events;
  "lib/functionGuards": typeof lib_functionGuards;
  "lib/functions": typeof lib_functions;
  "lib/geo": typeof lib_geo;
  "lib/images": typeof lib_images;
  "lib/importEmailPacing": typeof lib_importEmailPacing;
  "lib/jwks": typeof lib_jwks;
  "lib/localMode": typeof lib_localMode;
  "lib/log": typeof lib_log;
  "lib/manualEmails": typeof lib_manualEmails;
  "lib/mcpSigningKeys": typeof lib_mcpSigningKeys;
  "lib/memberships": typeof lib_memberships;
  "lib/oauthClientMetadata": typeof lib_oauthClientMetadata;
  "lib/oidc": typeof lib_oidc;
  "lib/orgOverview": typeof lib_orgOverview;
  "lib/outboundHttp": typeof lib_outboundHttp;
  "lib/outboundUserAgent": typeof lib_outboundUserAgent;
  "lib/participantFieldAnswerCounts": typeof lib_participantFieldAnswerCounts;
  "lib/participantFields": typeof lib_participantFields;
  "lib/placeSearch": typeof lib_placeSearch;
  "lib/protectedFetch": typeof lib_protectedFetch;
  "lib/protectedFetchAddress": typeof lib_protectedFetchAddress;
  "lib/protectedHttpsTransport": typeof lib_protectedHttpsTransport;
  "lib/protectedImageFetch": typeof lib_protectedImageFetch;
  "lib/publicSubmissions": typeof lib_publicSubmissions;
  "lib/receiptLookup": typeof lib_receiptLookup;
  "lib/registrationCounts": typeof lib_registrationCounts;
  "lib/registrationDays": typeof lib_registrationDays;
  "lib/registrations": typeof lib_registrations;
  "lib/reorder": typeof lib_reorder;
  "lib/resend": typeof lib_resend;
  "lib/resendApi": typeof lib_resendApi;
  "lib/resendErrors": typeof lib_resendErrors;
  "lib/sha256": typeof lib_sha256;
  "lib/slug": typeof lib_slug;
  "lib/storageReferences": typeof lib_storageReferences;
  "lib/stripeApiVersion": typeof lib_stripeApiVersion;
  "lib/tablePages": typeof lib_tablePages;
  "lib/totp": typeof lib_totp;
  "lib/users": typeof lib_users;
  "lib/verificationCodeRequests": typeof lib_verificationCodeRequests;
  "lib/verificationCodes": typeof lib_verificationCodes;
  "lib/waitlistEmails": typeof lib_waitlistEmails;
  "lib/writeConflicts": typeof lib_writeConflicts;
  "lib/zodMutations": typeof lib_zodMutations;
  mcp: typeof mcp;
  mcpImageFetch: typeof mcpImageFetch;
  mcpImages: typeof mcpImages;
  memberships: typeof memberships;
  "notifications/checkInNotification": typeof notifications_checkInNotification;
  "notifications/delivery": typeof notifications_delivery;
  "notifications/emailDelivery": typeof notifications_emailDelivery;
  "notifications/emailSend": typeof notifications_emailSend;
  "notifications/emailVerification": typeof notifications_emailVerification;
  "notifications/manage": typeof notifications_manage;
  "notifications/notificationConnection": typeof notifications_notificationConnection;
  "notifications/notificationDelivery": typeof notifications_notificationDelivery;
  "notifications/notificationError": typeof notifications_notificationError;
  "notifications/notificationEventSummary": typeof notifications_notificationEventSummary;
  "notifications/notificationHttp": typeof notifications_notificationHttp;
  "notifications/notificationLimits": typeof notifications_notificationLimits;
  "notifications/notificationMessage": typeof notifications_notificationMessage;
  "notifications/notificationTriggers": typeof notifications_notificationTriggers;
  "notifications/registrationNotification": typeof notifications_registrationNotification;
  "notifications/targets": typeof notifications_targets;
  oauthClientMetadata: typeof oauthClientMetadata;
  oauthGrants: typeof oauthGrants;
  organizations: typeof organizations;
  participantFields: typeof participantFields;
  payments: typeof payments;
  registrations: typeof registrations;
  setup: typeof setup;
  "tables/auditLog": typeof tables_auditLog;
  "tables/badges": typeof tables_badges;
  "tables/checkouts": typeof tables_checkouts;
  "tables/communications": typeof tables_communications;
  "tables/dev": typeof tables_dev;
  "tables/events": typeof tables_events;
  "tables/identity": typeof tables_identity;
  "tables/notifications": typeof tables_notifications;
  "tables/uploads": typeof tables_uploads;
  "tables/verification": typeof tables_verification;
  ticketActions: typeof ticketActions;
  tickets: typeof tickets;
  uploads: typeof uploads;
  users: typeof users;
  verificationCodeEmail: typeof verificationCodeEmail;
  verificationCodes: typeof verificationCodes;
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
  betterAuth: import("@/convex/betterAuth/_generated/component.js").ComponentApi<"betterAuth">;
  resend: import("@convex-dev/resend/_generated/component.js").ComponentApi<"resend">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
