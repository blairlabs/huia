import { Data, Result } from "effect";

/** Maximum number of rows an update by Registration ID import may change. */
export const ID_IMPORT_LIMIT = 500;

/** Failure when an update by Registration ID exceeds the row limit. */
export class ParticipantImportLimitExceeded extends Data.TaggedError(
  "ParticipantImportLimitExceeded",
)<{
  readonly operation: "checkParticipantImportLimit";
  readonly reason: "RowLimitExceeded";
  readonly limit: number;
  readonly rowCount: number;
  readonly message: string;
}> {}

/**
 * Checks an update by Registration ID import against the row limit.
 *
 * @returns `true` when the import is within the limit, or fails with `ParticipantImportLimitExceeded` when a Registration ID update has more than 500 rows.
 */
export function checkParticipantImportLimit(
  hasRegistrationId: boolean,
  rowCount: number,
): Result.Result<true, ParticipantImportLimitExceeded> {
  if (hasRegistrationId && rowCount > ID_IMPORT_LIMIT) {
    return Result.fail(
      new ParticipantImportLimitExceeded({
        operation: "checkParticipantImportLimit",
        reason: "RowLimitExceeded",
        limit: ID_IMPORT_LIMIT,
        rowCount,
        message: `Cannot update more than ${ID_IMPORT_LIMIT} registrations at once. Split the file into files of ${ID_IMPORT_LIMIT} rows or fewer.`,
      }),
    );
  }

  return Result.succeed(true);
}
