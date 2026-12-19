import { Data } from "effect";
import { z } from "zod";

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

/** Standard input closed while a prompt was waiting for an answer. */
export class PromptInputEndedError extends Data.TaggedError("PromptInputEndedError")<{
  readonly operation: "readLine";
  readonly reason: "InputClosed";
  readonly message: string;
}> {}

/** Either way a subprocess can fail to complete successfully. */
export type CommandError = CommandSpawnError | CommandFailedError;

/** Every expected failure a setup step or command can return to `main.ts`. */
export type DeployCliError =
  | FileAccessError
  | DotenvValueError
  | SettingMissingError
  | SettingInvalidError
  | UnknownSetupStepError
  | CommandError
  | PromptInputEndedError;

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
