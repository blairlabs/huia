import { ConvexError, v } from "convex/values";
import type { RegisteredMutation } from "convex/server";
import { Result, Schema, SchemaAST, SchemaIssue } from "effect";
import { mutation } from "@/convex/_generated/server";
import type { MutationCtx } from "@/convex/_generated/server";
import { auditedUserMutationContext } from "@/convex/lib/functions";
import { convexValidationErrorData } from "@/shared/convex-error";
import { shouldNeverHappen } from "@/shared/defects";

type ArgField = Schema.ConstraintCodec<unknown, string, never, unknown> & {
  readonly "~encoded.optionality": "required";
};

type ArgsSchema = Schema.Struct<Readonly<Record<string, ArgField>>>;

type MutationCustomization<CustomCtx, Extra> = {
  args: Record<string, never>;
  input: (
    ctx: MutationCtx,
    args: Record<string, never>,
    extra: Extra,
  ) => Promise<{ ctx: CustomCtx; onSuccess?: () => Promise<void> }>;
};

const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1();

function convexFieldValidator(name: PropertyKey, encoded: SchemaAST.AST) {
  if (SchemaAST.isString(encoded) && !SchemaAST.isOptional(encoded)) return v.string();

  return shouldNeverHappen(
    `No Convex validator for the ${encoded._tag} mutation argument "${String(name)}"`,
  );
}

function convexArgsValidator(schema: ArgsSchema) {
  const encoded = SchemaAST.toEncoded(schema.ast);

  if (!SchemaAST.isObjects(encoded) || encoded.indexSignatures.length > 0) {
    return shouldNeverHappen("Mutation arguments must be a struct without index signatures");
  }

  return v.object(
    Object.fromEntries(
      encoded.propertySignatures.map(({ name, type }) => [name, convexFieldValidator(name, type)]),
    ),
  );
}

function decodeOrThrow<Value>(decoded: Result.Result<Value, Schema.SchemaError>): Value {
  if (Result.isSuccess(decoded)) return decoded.success;

  throw new ConvexError(
    convexValidationErrorData(
      formatIssue(decoded.failure.issue).issues.map(({ path = [], message }) => ({
        path: path.map(String),
        message,
      })),
    ),
  );
}

function schemaCustomMutation<CustomCtx extends object, Extra extends object>(
  customization: MutationCustomization<CustomCtx, Extra>,
) {
  return <Args extends ArgsSchema, ReturnValue>(
    config: Extra & {
      args: Args;
      handler: (
        ctx: MutationCtx & CustomCtx,
        args: Args["Type"],
      ) => Promise<ReturnValue> | ReturnValue;
    },
  ): RegisteredMutation<"public", Args["Encoded"], Promise<ReturnValue>> => {
    const decodeArgs = Schema.decodeUnknownResult(config.args, { errors: "all" });

    return mutation({
      args: convexArgsValidator(config.args),
      handler: async (ctx, encodedArgs) => {
        const added = await customization.input(ctx, {}, config);
        const args = decodeOrThrow(decodeArgs(encodedArgs));
        const result = await config.handler({ ...ctx, ...added.ctx }, args);
        await added.onSuccess?.();

        return result;
      },
    });
  };
}

/**
 * Session-only Convex mutation builder that decodes its arguments with an Effect Schema struct once the caller is known to be signed in, auditing changes when the user has an active Membership, unless `audit` is `false`.
 *
 * @throws {ConvexError} From the mutation, when the caller isn't signed in or the arguments don't satisfy the schema.
 * @throws {Error} When the module loads, if an argument's encoded type has no Convex validator here, which is a defect.
 */
export const userSchemaMutation = schemaCustomMutation(auditedUserMutationContext);
