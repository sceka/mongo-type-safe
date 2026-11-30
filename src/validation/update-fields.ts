import { z } from "zod";
import { collectFieldSchemas } from "./schema-paths";
import { everySchemaVariant, isComparableSchema, isNumericSchema } from "./schema-types";

export interface UpdateField {
	readonly schema: z.ZodTypeAny;
	readonly optional: boolean;
	readonly numeric: boolean;
	readonly comparable: boolean;
}

const fieldsBySchema = new WeakMap<z.AnyZodObject, ReadonlyMap<string, UpdateField>>();

function canOmit(schema: z.ZodTypeAny, ancestors = new Set<z.ZodTypeAny>()): boolean {
	if (ancestors.has(schema)) return false;
	const next = new Set(ancestors).add(schema);
	// A default fills undefined on parsing, but the stored output field is required.
	if (schema instanceof z.ZodDefault) return false;
	if (schema instanceof z.ZodOptional || schema instanceof z.ZodUndefined ||
		schema instanceof z.ZodVoid || schema instanceof z.ZodAny || schema instanceof z.ZodUnknown) return true;
	if (schema instanceof z.ZodNullable || schema instanceof z.ZodBranded || schema instanceof z.ZodReadonly) {
		return canOmit(schema.unwrap(), next);
	}
	if (schema instanceof z.ZodCatch) return canOmit(schema.removeCatch(), next);
	if (schema instanceof z.ZodLazy) return canOmit(schema.schema, next);
	if (schema instanceof z.ZodEffects && schema._def.effect.type === "refinement") {
		return canOmit(schema.innerType(), next);
	}
	if (schema instanceof z.ZodUnion) {
		return (schema.options as z.ZodTypeAny[]).some(option => canOmit(option, next));
	}
	return false;
}

/** Reuse path metadata without weakening unions into independently writable fields. */
export function getUpdateFields(schema: z.AnyZodObject): ReadonlyMap<string, UpdateField> {
	const cached = fieldsBySchema.get(schema);
	if (cached) return cached;
	const fields = new Map<string, UpdateField>();
	for (const [path, field] of collectFieldSchemas(schema, { traverseUnions: false })) {
		fields.set(path, {
			schema: field,
			optional: canOmit(field),
			numeric: everySchemaVariant(field, isNumericSchema, { ignoreNullable: false }),
			comparable: everySchemaVariant(field, isComparableSchema, { ignoreNullable: false })
		});
	}
	fieldsBySchema.set(schema, fields);
	return fields;
}
