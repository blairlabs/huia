export function isEventFullForVisitor(input: {
  spotsRemaining: number | null;
  hasSubmissionKey: boolean;
  keyedResultPending: boolean;
}): boolean {
  if (input.spotsRemaining !== 0) return false;

  if (!input.hasSubmissionKey) return true;

  return !input.keyedResultPending;
}
