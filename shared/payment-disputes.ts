import { z } from "zod";

export const disputeStatusSchema = z.enum(["needs_response", "under_review", "won", "lost"]);
