import { z } from "zod";
import { PLACE_QUERY_MIN_CHARS } from "@/shared/limits";

/** Shared minimum-length message for Location search input and server validation. */
export const PLACE_QUERY_TOO_SHORT_MESSAGE = `Enter at least ${PLACE_QUERY_MIN_CHARS} characters to search`;

/** Trims Location search input before applying the minimum length, leaving further normalisation to the search service. */
export const placeQuerySchema = z
  .string()
  .trim()
  .min(PLACE_QUERY_MIN_CHARS, PLACE_QUERY_TOO_SHORT_MESSAGE);
