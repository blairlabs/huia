import { Data, Effect, Predicate } from "effect";
import type { PlatformError } from "effect";
import { z } from "zod";

/** Failure to read, write or create a file or directory that the deploy CLI manages. */
export class FileAccessError extends Data.TaggedError("FileAccessError")<{
  readonly operation: "readFile" | "writeFile" | "createDirectory" | "copyFile" | "removeDirectory";
  readonly reason: "NotFound" | "PermissionDenied" | "Failed";
  readonly file: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

const FILE_ACTIONS = {
  readFile: "Could not read",
  writeFile: "Could not write",
  createDirectory: "Could not create the directory",
  copyFile: "Could not copy",
  removeDirectory: "Could not remove the directory",
} as const satisfies Record<FileAccessError["operation"], string>;

const FILE_REASONS = {
  NotFound: "it does not exist",
  PermissionDenied: "permission was denied",
  Failed: "the system refused the request",
} as const satisfies Record<FileAccessError["reason"], string>;

function fileAccessReason(tag: PlatformError.SystemErrorTag): FileAccessError["reason"] {
  return tag === "NotFound" || tag === "PermissionDenied" ? tag : "Failed";
}

/**
 * Translates a `FileSystem` failure while doing `operation` on `file`, for use with `Effect.catchTag("PlatformError", …)`.
 *
 * @returns A handler that fails with `FileAccessError` naming `file`, or dies when the platform rejected the argument itself, such as a path with a null byte.
 */
export function failFileAccess(operation: FileAccessError["operation"], file: string) {
  return (error: PlatformError.PlatformError): Effect.Effect<never, FileAccessError> => {
    if (Predicate.isTagged(error.reason, "BadArgument")) return Effect.die(error);

    const reason = fileAccessReason(error.reason._tag);
    const code = systemErrorCode(error.reason.cause) ?? error.reason._tag;

    return Effect.fail(
      new FileAccessError({
        operation,
        reason,
        file,
        message: `${FILE_ACTIONS[operation]} ${file} because ${FILE_REASONS[reason]} (${code}). Check that the path exists and is writable, then run the command again.`,
        cause: error,
      }),
    );
  };
}

/** A value that cannot be written to a `.env` file without corrupting it. */
export class DotenvValueError extends Data.TaggedError("DotenvValueError")<{
  readonly operation: "formatDotenvValue";
  readonly reason: "ContainsNewline" | "UnquotableValue";
  readonly message: string;
}> {}

/** A required setting that is absent or empty in the settings file. */
export class SettingMissingError extends Data.TaggedError("SettingMissingError")<{
  readonly operation: "requireSetting";
  readonly reason: "MissingOrEmpty";
  readonly name: string;
  readonly file: string;
  readonly message: string;
}> {}

/** A setting whose saved value is not one the deploy CLI accepts. */
export class SettingInvalidError extends Data.TaggedError("SettingInvalidError")<{
  readonly operation: "siteMode" | "startStep";
  readonly reason: "UnknownValue" | "InvalidUrl";
  readonly name: string;
  readonly value: string;
  readonly message: string;
}> {}

/** A command that asks questions was run without a terminal to ask them in. */
export class TerminalRequiredError extends Data.TaggedError("TerminalRequiredError")<{
  readonly operation: "requireTerminal";
  readonly reason: "NotATerminal";
  readonly command: "setup" | "update";
  readonly message: string;
}> {}

/** A subprocess that could not be started. */
export class CommandSpawnError extends Data.TaggedError("CommandSpawnError")<{
  readonly operation: "run";
  readonly reason: "NotFound" | "PermissionDenied" | "Failed";
  readonly command: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** A subprocess that started and exited with a non-zero status. */
export class CommandFailedError extends Data.TaggedError("CommandFailedError")<{
  readonly operation: "runChecked";
  readonly reason: "NonZeroExit";
  readonly command: string;
  readonly subcommand: string;
  readonly exitCode: number;
  readonly stderr: string;
  readonly message: string;
}> {}

/** A subprocess that exited successfully but printed output the deploy CLI cannot use. */
export class CommandOutputError extends Data.TaggedError("CommandOutputError")<{
  readonly operation: "readDeploymentUrls" | "readLatestJwks" | "pullRelease";
  readonly reason: "InvalidJson" | "UnexpectedShape";
  readonly command: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** The user declined to retry after a network failure that was already shown to them. */
export class RetryDeclinedError extends Data.TaggedError("RetryDeclinedError")<{
  readonly operation: "retryWhileUnreachable";
  readonly reason: "Declined";
  readonly host: string;
  readonly message: string;
}> {}

/** An HTTP request that never produced a JSON response. */
export class HttpRequestError extends Data.TaggedError("HttpRequestError")<{
  readonly operation: "fetchJson" | "fetchStatus";
  readonly reason: "Unreachable" | "InvalidJson";
  readonly host: string;
  readonly status: number | null;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** The Cloudflare API refused a request or answered with something the deploy CLI cannot use. */
export class CloudflareError extends Data.TaggedError("CloudflareError")<{
  readonly operation: "request" | "findZone" | "pointHostnameAtTunnel";
  readonly reason: "InvalidToken" | "Rejected" | "UnexpectedResponse" | "NoZone" | "BlockingRecord";
  readonly subject: string;
  readonly message: string;
}> {}

/** A Convex admin action that could not run or that Convex rejected. */
export class ConvexActionError extends Data.TaggedError("ConvexActionError")<{
  readonly operation: "runAdminAction";
  readonly reason: "InvalidUrl" | "Rejected" | "Failed" | "UnexpectedResponse";
  readonly functionPath: string;
  readonly message: string;
}> {}

/** The container registry refused a request, or no usable login is saved for it. */
export class RegistryError extends Data.TaggedError("RegistryError")<{
  readonly operation: "readLogin" | "requestToken" | "listTags";
  readonly reason:
    | "NoSavedLogin"
    | "ConfigInvalid"
    | "LoginRefused"
    | "BadStatus"
    | "UnexpectedResponse";
  readonly message: string;
}> {}

/** The recorded release is missing, or a pulled image has no digest to pin. */
export class ReleaseError extends Data.TaggedError("ReleaseError")<{
  readonly operation: "readRelease" | "pullRelease";
  readonly reason: "NotRecorded" | "DigestMissing";
  readonly message: string;
}> {}

/** The Convex CLI ran but did not do what a setup step needs. */
export class ConvexSetupError extends Data.TaggedError("ConvexSetupError")<{
  readonly operation: "login" | "createProject" | "createDeployment" | "createDeployKey";
  readonly reason: "NonZeroExit" | "UnexpectedOutput";
  readonly exitCode: number;
  readonly message: string;
}> {}

/** A third-party API (Resend or Stripe) refused a request or answered with something the deploy CLI cannot use. */
export class ServiceApiError extends Data.TaggedError("ServiceApiError")<{
  readonly operation: "request";
  readonly provider: "Resend" | "Stripe";
  readonly reason: "InvalidKey" | "Rejected" | "UnexpectedResponse";
  readonly subject: string;
  readonly status: number | null;
  readonly message: string;
}> {}

/** An OpenID Connect issuer whose discovery document could not be loaded. */
export class OidcDiscoveryError extends Data.TaggedError("OidcDiscoveryError")<{
  readonly operation: "checkDiscovery";
  readonly reason: "InvalidIssuer" | "Unreachable" | "BadStatus";
  readonly issuer: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** A DNS lookup that failed for a reason other than the name having no address. */
export class DnsLookupError extends Data.TaggedError("DnsLookupError")<{
  readonly operation: "resolve4";
  readonly reason: "ResolverFailed";
  readonly hostname: string;
  readonly code: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** The site did not answer over HTTPS before the deadline. */
export class StartupTimeoutError extends Data.TaggedError("StartupTimeoutError")<{
  readonly operation: "waitForHttps";
  readonly reason: "TimedOut";
  readonly appUrl: string;
  readonly message: string;
}> {}

/** Either way a subprocess can fail to complete successfully. */
export type CommandError = CommandSpawnError | CommandFailedError;

/** Every expected failure a setup step or command can return to `cli.ts`, which `exit.ts` turns into a message and an exit code. */
export type DeployCliError =
  | FileAccessError
  | DotenvValueError
  | SettingMissingError
  | SettingInvalidError
  | TerminalRequiredError
  | CommandError
  | CommandOutputError
  | HttpRequestError
  | RetryDeclinedError
  | CloudflareError
  | ConvexActionError
  | RegistryError
  | ReleaseError
  | ConvexSetupError
  | ServiceApiError
  | StartupTimeoutError;

const systemCodeSchema = z.string().regex(/^E[A-Z\d]+$/);

/** Returns the system error code (such as `ENOENT`) of `cause`, or `undefined` for anything that is not a system error. */
export function systemErrorCode(cause: unknown): string | undefined {
  if (!(cause instanceof Error) || !("code" in cause)) return undefined;

  const parsed = systemCodeSchema.safeParse(cause.code);

  return parsed.success ? parsed.data : undefined;
}

/** Maps a system error code to the reason a file or subprocess operation failed. */
export function systemFailureReason(code: string): "NotFound" | "PermissionDenied" | "Failed" {
  switch (code) {
    case "ENOENT":
      return "NotFound";
    case "EACCES":
    case "EPERM":
      return "PermissionDenied";
    default:
      return "Failed";
  }
}
