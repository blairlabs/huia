/** Serialisable description of an error thrown inside a web worker. */
export type WorkerErrorDetails = { name: string; message: string };

/** Describes a thrown value as a serialisable name and message without including arbitrary data. */
export function describeWorkerError(cause: unknown): WorkerErrorDetails {
  if (cause instanceof Error) return { name: cause.name, message: cause.message };

  return { name: "UnknownError", message: "A non-error value was thrown" };
}
