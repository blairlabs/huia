/** Nitro fetch handler for `/health` that responds with plain-text `"ok"`. */
export default {
  fetch: () => new Response("ok"),
};
