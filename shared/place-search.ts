import { z } from "zod";
import { PLACE_QUERY_MIN_CHARS } from "@/shared/limits";

export const PLACE_QUERY_TOO_SHORT_MESSAGE = `Enter at least ${PLACE_QUERY_MIN_CHARS} characters to search`;

export const placeQuerySchema = z
  .string()
  .trim()
  .min(PLACE_QUERY_MIN_CHARS, PLACE_QUERY_TOO_SHORT_MESSAGE);
