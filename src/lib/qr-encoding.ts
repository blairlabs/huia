import { Data, Result } from "effect";
import QRCodeLib from "qrcode";

/** Error correction levels accepted by `encodeQrCode`. */
export type QrErrorCorrectionLevel = "L" | "M" | "Q" | "H";

/** Encoded QR symbol with its square module matrix. */
export type QrSymbol = ReturnType<typeof QRCodeLib.create>;

const DATA_TOO_LARGE_MESSAGE = "The amount of data is too big to be stored in a QR Code";

/** Expected failure when a value cannot be encoded as a QR code; `EncodingFailed` carries an unclassified `qrcode` error. */
export class QrEncodingError extends Data.TaggedError("QrEncodingError")<{
  readonly operation: "encodeQrCode";
  readonly reason: "EmptyValue" | "DataTooLarge" | "EncodingFailed";
  readonly valueLength: number;
  readonly message: string;
  readonly cause?: unknown;
}> {}

/**
 * Encodes `value` as a QR symbol, translating `qrcode` failures into a classified `QrEncodingError`.
 *
 * @returns The encoded symbol, or fails with `QrEncodingError` for an empty value, a value beyond QR capacity, or any other `qrcode` failure.
 */
export function encodeQrCode(
  value: string,
  errorCorrectionLevel: QrErrorCorrectionLevel,
): Result.Result<QrSymbol, QrEncodingError> {
  if (value === "") {
    return Result.fail(
      new QrEncodingError({
        operation: "encodeQrCode",
        reason: "EmptyValue",
        valueLength: 0,
        message: "Cannot encode an empty value as a QR code. Provide a non-empty value.",
      }),
    );
  }

  try {
    return Result.succeed(QRCodeLib.create(value, { errorCorrectionLevel }));
  } catch (cause) {
    const tooLarge = cause instanceof Error && cause.message === DATA_TOO_LARGE_MESSAGE;

    return Result.fail(
      new QrEncodingError({
        operation: "encodeQrCode",
        reason: tooLarge ? "DataTooLarge" : "EncodingFailed",
        valueLength: value.length,
        message: tooLarge
          ? "The value is too large to encode as a QR code. Use a shorter value."
          : "The value could not be encoded as a QR code. Retry with a different value.",
        cause,
      }),
    );
  }
}
