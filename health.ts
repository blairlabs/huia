import { answerHealthCheck } from "@/lib/web-server";

/** Nitro fetch handler for `/health`. */
export default { fetch: answerHealthCheck };
