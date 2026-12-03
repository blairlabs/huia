import { createApi } from "@convex-dev/better-auth";
import { createAuthSchemaOptions } from "@/convex/auth";
import schema from "@/convex/betterAuth/schema";

export const {
  create,
  findOne,
  findMany,
  updateOne,
  updateMany,
  deleteOne,
  deleteMany,
  consumeOne,
  incrementOne,
} = createApi(schema, createAuthSchemaOptions);
