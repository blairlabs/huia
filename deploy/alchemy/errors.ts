import { UserFacingError } from "alchemy/UserFacingError";
import { Data } from "effect";

/** A setting, stage or account that Huia cannot be deployed with. Alchemy prints the message alone. */
export class SiteSettingsError extends Data.TaggedError("SiteSettingsError")<{
  readonly operation:
    | "nameSite"
    | "readDomain"
    | "readWorkersDevName"
    | "readAuthSecret"
    | "readSentryDsn"
    | "readOtlpTracesUrl";
  readonly reason:
    | "InvalidStage"
    | "InvalidDomain"
    | "NoWorkersDevName"
    | "WrongWorkersDevName"
    | "WeakSecret"
    | "InvalidCharacters"
    | "InvalidSentryDsn"
    | "InvalidOtlpTracesUrl";
  readonly message: string;
}> {
  readonly [UserFacingError] = true;
}

/** An auth secret that a deploy would have replaced on a site that already has one. */
export class AuthSecretError extends Data.TaggedError("AuthSecretError")<{
  readonly operation: "keepSiteSecret";
  readonly reason: "DiffersFromSaved" | "DiffersFromConvex";
  readonly variable: string;
  readonly message: string;
}> {
  readonly [UserFacingError] = true;
}

/** A Convex request that failed. It has no cause, because Convex's replies and parser errors can hold secrets, and Alchemy logs causes. */
export class ConvexRequestError extends Data.TaggedError("ConvexRequestError")<{
  readonly operation:
    | "createDeployKey"
    | "deleteDeployKey"
    | "listVariables"
    | "readSigningKeys"
    | "storeAuthSecrets"
    | "storeSigningKeys";
  readonly reason: "Unreachable" | "Refused" | "UnexpectedAnswer";
  readonly status: number | null;
  readonly message: string;
}> {
  readonly [UserFacingError] = true;
}
