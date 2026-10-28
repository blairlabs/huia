// Nitro answers this before the Start handler runs, so neither React nor
// Convex is involved. `nitro.config.ts` points /healthz at this file.
export default {
  fetch: () => new Response("ok"),
};
