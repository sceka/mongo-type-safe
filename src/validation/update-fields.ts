import { z } from "zod";
import { collectFieldSchemas, unwrapSchema } from "./schema-paths";
import { canOmitSchema, everySchemaVariant, isComparableSchema, isNumericSchema } from "./schema-types";

export interface UpdateField {
	readonly schema: z.ZodTypeAny;
	readonly optional: boolean;
	readonly numeric: boolean;
	readonly comparable: boolean;
	readonly element?: z.ZodTypeAny;
}

function arrayElement(schema: z.ZodTypeAny): z.ZodTypeAny | undefined {
	const base = unwrapSchema(schema, { preserveNullable: true });
	if (base instanceof z.ZodArray) return base.element;
	// An explicit union with undefined has the same stored type as an optional array.
	if (base instanceof z.ZodUnion) {
		const options = (base.options as z.ZodTypeAny[]).filter(option => !(option instanceof z.ZodUndefined));
		if (options.length === 1) {
			const option = unwrapSchema(options[0], { preserveNullable: true });
			if (option instanceof z.ZodArray) return option.element;
		}
	}
	return undefined;
}

const fieldsBySchema = new WeakMap<z.AnyZodObject, ReadonlyMap<string, UpdateField>>();

/** Reuse path metadata without weakening unions into independently writable fields. */
export function getUpdateFields(schema: z.AnyZodObject): ReadonlyMap<string, UpdateField> {
	const cached = fieldsBySchema.get(schema);
	if (cached) return cached;
	const fields = new Map<string, UpdateField>();
	for (const [path, field] of collectFieldSchemas(schema, { traverseUnions: false })) {
		fields.set(path, {
			schema: field,
			optional: canOmitSchema(field),
			numeric: everySchemaVariant(field, isNumericSchema, { ignoreNullable: false }),
			comparable: everySchemaVariant(field, isComparableSchema, { ignoreNullable: false }),
			element: arrayElement(field)
		});
	}
	fieldsBySchema.set(schema, fields);
	return fields;
}
