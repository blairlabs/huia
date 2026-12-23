import { BunDns, BunRuntime, BunServices } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { outboundHttpClientLayer } from "../../convex/lib/outboundHttp.ts";
import { runHuia } from "./cli.ts";
import { cloudflareLayer } from "./cloudflare.ts";
import { convexCliLayer } from "./convex-cli.ts";
import { dockerLayer } from "./docker.ts";
import { providerApiLayer } from "./provider-api.ts";
import { registryLayer } from "./registry.ts";
import { serverLockLayer } from "./server-lock.ts";

const services = Layer.mergeAll(
  BunServices.layer,
  BunDns.layer,
  outboundHttpClientLayer,
  dockerLayer,
  convexCliLayer,
  cloudflareLayer,
  registryLayer,
  providerApiLayer,
  serverLockLayer,
);

BunRuntime.runMain(runHuia.pipe(Effect.provide(services)));
