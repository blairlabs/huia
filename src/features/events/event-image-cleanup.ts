/** Fallback copy for a failed Event image upload, shown by auto-save when the failure carries no user-facing message. */
export const EVENT_IMAGE_UPLOAD_FAILED = "Could not upload event image";

/** Label for a failed attempt to remove the partial files of an Event image upload that did not complete. */
export const EVENT_IMAGE_CLEANUP_FAILED = "Could not clean up the failed event image upload";

/**
 * Decides whether a failed cleanup deserves its own toast beside the upload failure.
 *
 * @param uploadMessage - User-facing message for the upload failure, which auto-save shows once.
 * @param cleanupMessage - User-facing message for the failed removal of the partial upload.
 * @returns The labelled cleanup message, or `null` when it would repeat the message already shown for the upload failure.
 */
export function eventImageCleanupNotice(
  uploadMessage: string,
  cleanupMessage: string,
): string | null {
  if (cleanupMessage === uploadMessage) return null;

  return cleanupMessage === EVENT_IMAGE_CLEANUP_FAILED
    ? cleanupMessage
    : `${EVENT_IMAGE_CLEANUP_FAILED}: ${cleanupMessage}`;
}
