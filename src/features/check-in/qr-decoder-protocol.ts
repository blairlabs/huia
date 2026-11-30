export type QrDecodeRequest = {
  id: number;
  bitmap: ImageBitmap;
};

export type QrDecodeResponse =
  | { type: "ready" }
  | { type: "unavailable" }
  | { type: "decoded"; id: number; value: string | null }
  | { type: "failed"; id: number };
