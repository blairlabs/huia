import { serve } from "srvx";
import { staticMiddleware } from "srvx/static";
import { fileURLToPath } from "node:url";
import handler from "./dist/server/server.js";

const port = Number(process.env.PORT ?? 3000);

serve({
  port,
  middleware: [
    // Caddy compresses responses and sets cache headers on /assets/*, so
    // neither belongs here.
    staticMiddleware({
      dir: fileURLToPath(new URL("./dist/client/", import.meta.url)),
      compress: false,
    }),
  ],
  fetch: (request) => {
    if (new URL(request.url).pathname === "/healthz") {
      return new Response("ok");
    }

    return handler.fetch(request);
  },
});
