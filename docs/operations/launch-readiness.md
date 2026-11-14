# Launch readiness

Assessment date: 14 November 2026. Lectern is not yet verified for organisational use. This assessment covers selected code paths and local automated tests, not an exhaustive security audit.

## Launch target

First launch: 30 organisers, up to 200 registrations per event, and low simultaneous registration traffic. The intended deployment is the app in Docker on a VPS with Convex Cloud as the backend. Recovery objectives and the actual deployment remain to be selected.

## Coverage

| Area                         | Evidence                                                                                                                                             | Status                                                                                                                                                 |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Organiser authorisation      | `convex/lib/auth.ts` derives the user from the JWT and checks active membership; inspected membership changes and ticket check-in call these helpers | Negative tests cover participant lists and exports, waitlists, campaign lists, check-in and bulk deletion; exhaustive public-function coverage remains |
| Registration integrity       | Registration, capacity, checkout lifecycle and webhook behavior have local tests                                                                     | Local tests only; real-service rehearsal remains                                                                                                       |
| Rotating QR codes            | Issuance moved from a clock-dependent cached query to an action; tests refresh after expiry and check in with the new code                           | Fixed locally; deployment verification remains                                                                                                         |
| Query bounds                 | Participant lists use a capped list, exports paginate, search takes bounded results; Participant Fields have an enforced per-event cap               | Reviewed selected paths; load verification remains                                                                                                     |
| Live failures and contention | No deployment configuration in this checkout or connected Convex tools                                                                               | Not assessed                                                                                                                                           |
| Recovery                     | No backup or restore evidence collected                                                                                                              | Not assessed                                                                                                                                           |

## Fix before launch

1. Establish the intended hosting and Convex deployment, expected event size, peak concurrent registrations, and acceptable data loss and outage duration. Confirm that local authentication, payment emulation and the dev mailbox cannot be reached in that environment. Never use the dev reset command on live data.
2. Backend quotas now bound successful anonymous registration, waitlist joins and new checkout attempts to an initial burst of 40 per event, replenished at 20 per minute across those entry points. Completed checkout and duplicate waitlist retries do not consume quota. Failed mutations roll back quota along with their data. These limits bound sustained writes and confirmation emails, but do not verify email ownership, prevent a patient attacker filling an event, or limit failed request traffic. Add email verification or a server-verified challenge if abuse occurs. Quotas are per event, so a school sharing an IP does not share a separate IP quota.
3. Complete an authorisation matrix for every public query, mutation and action. Exercise anonymous users, users without membership, revoked members, active organisers and resource IDs from a different organisation. Public ticket and preview tokens are bearer credentials and need separate negative tests. Current helper checks are evidence for the inspected paths only.
4. Rehearse free registration and paid checkout on the intended staging setup. Verify successful payments, duplicate and delayed webhooks, payment expiry, refunds, seat release and confirmation delivery. Verify that a paid participant gets one registration and one usable ticket after retries. Use test payments and controlled recipients.
5. Load the intended event size and registration burst. Measure registration failures, transaction contention, bytes and documents read, check-in latency and campaign completion. Event counters are shared writes; a code review cannot establish their capacity under the intended burst.
6. Configure failure alerts for the app server, Convex functions, scheduled work, payment webhooks and email delivery. Exercise one controlled failure and confirm that an operator receives the alert and can identify the affected registration or campaign without exposing ticket tokens or attendee answers.
7. Configure backups and restore a snapshot into a separate deployment. Verify registration counts, tickets, custom answers and referenced files after restore. Record recovery time, backup age and an operator procedure before accepting live registrations.
8. Set a participant-data retention policy and a deletion procedure, including exported CSVs and backups. Decide how schema changes will be handled once real data exists; the repository currently permits destructive development resets and has no production migration policy.

## Functional launch scenario

`convex/launchReadiness.test.ts` seeds 30 organisers and 200 participants. Every organiser reads the complete participant list with matching tickets. All participants are checked in, duplicate scans remain idempotent, and the final checked-in count is 200. Negative tests exercise anonymous, unknown, revoked and other-organisation callers, including revocation between requests. Cloud-mode tests verify that the dev mailbox and destructive seed reset are blocked. These are functional checks in convex-test, not a measurement of Convex Cloud throughput or latency.

## Verification

Run `pnpm check:changed` for local changes. Local function tests cannot prove external service configuration, authentication issuer settings, network isolation, browser workflows, backup recovery or production load capacity.

After deployment, keep a ticket page open across multiple QR expiry windows and scan the refreshed code. This verifies the actual deployed action and client, including the cache behavior that local function tests do not emulate.

No readiness score is assigned because the full authorisation, reviewer, live insights and performance passes have not completed. Missing evidence is an open launch gate.

## Local verification completed

The complete local suite passes 668 tests. The abuse tests fail when quota rejection is removed and pass with enforcement restored. The backend and rate-limiter component push successfully to the checkout's isolated local deployment. A running browser ticket page displays its QR and changes the QR across a time-step boundary without a ticket write. This proves local runtime refresh, not cloud configuration or real payment delivery.

The quota defaults allow 40 immediate successful submissions per event and replenish 20 per minute. This is an initial operating policy for low expected concurrency, not a measured capacity limit. If legitimate traffic exceeds it, adjust the policy after reviewing traffic rather than adding client-side bypasses.
