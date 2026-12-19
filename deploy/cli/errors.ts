import { Data } from "effect";

/** Failure to read, write or create a file or directory that the deploy CLI manages. */
export class FileAccessError extends Data.TaggedError("FileAccessError")<{
  readonly operation: "readFile" | "writeFile" | "createDirectory";
  readonly reason: "NotFound" | "PermissionDenied" | "Failed";
  readonly file: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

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
  readonly operation: "siteMode";
  readonly reason: "UnknownValue";
  readonly name: string;
  readonly value: string;
  readonly message: string;
}> {}

/** A `huia setup <step>` request naming a step that does not exist. */
export class UnknownSetupStepError extends Data.TaggedError("UnknownSetupStepError")<{
  readonly operation: "setup";
  readonly reason: "UnknownStep";
  readonly step: string;
  readonly message: string;
}> {}

/** Every expected failure a setup step or command can return to `main.ts`. */
export type DeployCliError =
  | FileAccessError
  | DotenvValueError
  | SettingMissingError
  | SettingInvalidError
  | UnknownSetupStepError;
