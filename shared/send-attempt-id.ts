import { z } from "zod";

/** Client-minted id for one click of a send button, reused on retry so the server acts at most once per click. */
export const sendAttemptIdSchema = z.uuid("Reload the page and try again.");
