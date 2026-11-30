import { z } from "zod";
import { collectFieldSchemas, unwrapSchema } from "./schema-paths";
import { everySchemaVariant, isComparableSchema, isStringSchema } from "./schema-types";

const filterSchemas = new WeakMap<z.AnyZodObject, z.ZodTypeAny>();

function createFieldCondition(field: z.ZodTypeAny): z.ZodTypeAny {
	const shape: z.ZodRawShape = {
		$eq: field.optional(),
		$ne: field.optional(),
		$in: z.array(field).optional(),
		$nin: z.array(field).optional(),
		$exists: z.boolean().optional()
	};
	if (everySchemaVariant(field, isComparableSchema)) {
		const comparison = unwrapSchema(field).refine(value => value != null, "Expected a comparison value");
		for (const operator of ["$gt", "$gte", "$lt", "$lte"]) shape[operator] = comparison.optional();
	}
	if (everySchemaVariant(field, isStringSchema)) shape.$regex = z.instanceof(RegExp).optional();

	const operators: z.ZodTypeAny = z.object({
		...shape,
		$not: z.lazy(() => operators).optional()
	}).strict().refine(value => Object.keys(value).length > 0, "Expected a filter operator");

	return z.unknown().superRefine((value, context) => {
		// An operator document must never fall back to a permissive object schema.
		const isOperator = value !== null && typeof value === "object" && !Array.isArray(value) &&
			Object.keys(value).some(key => key.startsWith("$"));
		const result = (isOperator ? operators : field).safeParse(value);
		if (!result.success) {
			for (const issue of result.error.issues) context.addIssue(issue);
		}
	}).optional();
}

/** Compile once per immutable Zod schema and reuse across collection operations. */
export function createFilterSchema(schema: z.AnyZodObject): z.ZodTypeAny {
	const cached = filterSchemas.get(schema);
	if (cached) return cached;

	const shape: z.ZodRawShape = Object.create(null);
	for (const [path, field] of collectFieldSchemas(schema)) shape[path] = createFieldCondition(field);

	const recursiveFilter = z.lazy(() => filter);
	const filter: z.ZodTypeAny = z.object({
		...shape,
		$or: z.array(recursiveFilter).nonempty().optional(),
		$and: z.array(recursiveFilter).nonempty().optional(),
		$nor: z.array(recursiveFilter).nonempty().optional()
	}).strict();
	filterSchemas.set(schema, filter);
	return filter;
}
