import { z } from "zod";
import { unwrapSchema } from "./schema-paths";

/** Check all value variants, with nullable comparisons allowed only for filters. */
export function everySchemaVariant(
	schema: z.ZodTypeAny,
	predicate: (schema: z.ZodTypeAny) => boolean,
	{ ignoreNullable = true } = {},
	ancestors = new Set<z.ZodTypeAny>()
): boolean {
	const base = unwrapSchema(schema, { preserveNullable: !ignoreNullable });
	if (ancestors.has(base)) return false;
	if (base instanceof z.ZodUnion || base instanceof z.ZodDiscriminatedUnion) {
		const next = new Set(ancestors).add(base);
		const options = (base.options as z.ZodTypeAny[]).filter(option =>
			!(option instanceof z.ZodUndefined) && !(ignoreNullable && option instanceof z.ZodNull));
		return options.length > 0 && options.every(option =>
			everySchemaVariant(option, predicate, { ignoreNullable }, next));
	}
	return predicate(base);
}

function enumValues(schema: z.ZodNativeEnum<z.EnumLike>): (string | number)[] {
	// Numeric TypeScript enums also contain reverse mappings; keep actual values.
	return Object.values(schema.enum).filter(value => schema.safeParse(value).success);
}

export function isStringSchema(schema: z.ZodTypeAny): boolean {
	if (schema instanceof z.ZodString || schema instanceof z.ZodEnum) return true;
	if (schema instanceof z.ZodLiteral) return typeof schema.value === "string";
	if (schema instanceof z.ZodNativeEnum) {
		const values = enumValues(schema);
		return values.length > 0 && values.every(value => typeof value === "string");
	}
	return false;
}

export function isNumericSchema(schema: z.ZodTypeAny): boolean {
	if (schema instanceof z.ZodNumber) return true;
	if (schema instanceof z.ZodLiteral) return typeof schema.value === "number";
	if (schema instanceof z.ZodNativeEnum) {
		const values = enumValues(schema);
		return values.length > 0 && values.every(value => typeof value === "number");
	}
	return false;
}

export function isComparableSchema(schema: z.ZodTypeAny): boolean {
	if (isStringSchema(schema) || isNumericSchema(schema) || schema instanceof z.ZodDate) return true;
	if (schema instanceof z.ZodNativeEnum) {
		const values = enumValues(schema);
		return values.length > 0 && values.every(value => typeof value === "string" || typeof value === "number");
	}
	return false;
}
