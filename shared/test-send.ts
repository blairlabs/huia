import { z } from "zod";

/** Client-minted id for one click of a test send button, reused on retry so the server sends at most once per click. */
export const testSendIdSchema = z.uuid("Reload the page and send the test again");
