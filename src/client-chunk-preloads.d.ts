/** Chunk URLs of lazily loaded client modules, for the server render to preload; empty in dev and on the client. See `tools/vite/client-chunk-preloads.ts`. */
declare module "virtual:client-chunk-preloads" {
  /** For each configured name, the URLs of its chunk and the chunks it imports. */
  export const clientChunkPreloads: Readonly<Record<string, readonly string[]>>;
}
