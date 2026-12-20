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
        message: `Update by Registration ID has ${rowCount} rows, over the ${ID_IMPORT_LIMIT}-row limit`,
      }),
    );
  }

  return Result.succeed(true);
}
