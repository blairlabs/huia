import { z } from "zod";

export type SharedArgDerivation = "mcp-default" | "not-nullable" | "rejects-empty" | "items";

export type SharedArgProvenance = {
  readonly sharedArgs: z.ZodObject;
  readonly key: string;
  readonly derivations: readonly SharedArgDerivation[];
};

export const sharedArgProvenance = new WeakMap<z.core.$ZodType, SharedArgProvenance>();

export const EMPTY_STRING_CLEARS_MESSAGE =
  "Pass null to clear this field, or omit it to leave it unchanged";

export function fromShared<
  Fields extends Readonly<Record<string, z.ZodType>>,
  Key extends keyof Fields & string,
>(sharedArgs: z.ZodObject<Fields>, key: Key, description?: string): Fields[Key] {
  const shared = sharedArgs.shape[key];
  const field = description === undefined ? shared.clone() : shared.describe(description);

  sharedArgProvenance.set(field, { sharedArgs, key, derivations: [] });

  return field;
}

export function itemsFromShared<
  Fields extends Readonly<Record<string, z.ZodType>>,
  ItemFields extends Readonly<Record<string, z.ZodType>>,
>(
  sharedArgs: z.ZodObject<Fields>,
  key: keyof Fields & string,
  itemFields: ItemFields,
  description: string,
  maxItems?: number,
) {
  const item = z.object(itemFields);
  const items = maxItems === undefined ? z.array(item) : z.array(item).max(maxItems);
  const field = items.optional().describe(description);

  sharedArgProvenance.set(item, { sharedArgs, key: `${key}[]`, derivations: ["items"] });
  sharedArgProvenance.set(field, { sharedArgs, key, derivations: ["items"] });

  return field;
}

function derivedFrom<Field extends z.ZodType>(
  source: z.ZodType,
  field: Field,
  derivation: SharedArgDerivation,
): Field {
  const provenance = sharedArgProvenance.get(source);

  if (!provenance) throw new Error(`Build the field with fromShared() before ${derivation}`);

  const described = source.description === undefined ? field : field.describe(source.description);

  sharedArgProvenance.set(described, {
    ...provenance,
    derivations: [...provenance.derivations, derivation],
  });

  return described;
}

export function withMcpDefault<Field extends z.ZodType>(
  field: Field,
  value: z.util.NoUndefined<z.output<Field>>,
) {
  return derivedFrom(field, field.default(value), "mcp-default");
}

export function withoutNull<Inner extends z.ZodType>(field: z.ZodOptional<z.ZodNullable<Inner>>) {
  return derivedFrom(field, field.unwrap().unwrap().optional(), "not-nullable");
}

export function nonEmptyText(field: z.ZodString, message: string) {
  return derivedFrom(field, field.min(1, message), "rejects-empty");
}

export function rejectEmptyString(
  field: z.ZodOptional<z.ZodNullable<z.ZodString>>,
  message = EMPTY_STRING_CLEARS_MESSAGE,
) {
  return derivedFrom(
    field,
    field.unwrap().unwrap().min(1, message).nullable().optional(),
    "rejects-empty",
  );
}
