export type ConfirmationSendResult =
  | { status: "sent" }
  | { status: "skipped" }
  | { status: "missing" };
