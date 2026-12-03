import { z } from "zod";
import { ObjectId } from "mongodb";
import { collectFieldSchemas, unwrapSchema } from "./schema-paths";
import { everySchemaVariant, isComparableSchema, isStringSchema } from "./schema-types";

type ValidationMode = "sync" | "async";

const filterSchemas = {
	sync: new WeakMap<z.AnyZodObject, z.ZodTypeAny>(),
	async: new WeakMap<z.AnyZodObject, z.ZodTypeAny>()
};

function createFieldCondition(field: z.ZodTypeAny, mode: ValidationMode): z.ZodTypeAny {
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

	function schemaFor(value: unknown): z.ZodTypeAny {
		// An operator document must never fall back to a permissive object schema.
		const isOperator = value !== null && typeof value === "object" && !Array.isArray(value) &&
			Object.keys(value).some(key => key.startsWith("$"));
		return isOperator ? operators : field;
	}

	function appendIssues(result: z.SafeParseReturnType<unknown, unknown>, context: z.RefinementCtx): void {
		if (!result.success) {
			for (const issue of result.error.issues) context.addIssue(issue);
		}
	}

	const condition = mode === "async"
		? z.unknown().superRefine(async (value, context) => {
			appendIssues(await schemaFor(value).safeParseAsync(value), context);
		})
		: z.unknown().superRefine((value, context) => {
			appendIssues(schemaFor(value).safeParse(value), context);
		});
	return condition.optional();
}

/** Compile once per immutable Zod schema and reuse across collection operations. */
export function createFilterSchema(schema: z.AnyZodObject, mode: ValidationMode = "sync"): z.ZodTypeAny {
	const cache = filterSchemas[mode];
	const cached = cache.get(schema);
	if (cached) return cached;

	const shape: z.ZodRawShape = Object.create(null);
	for (const [path, field] of collectFieldSchemas(schema)) shape[path] = createFieldCondition(field, mode);
	if (!Object.prototype.hasOwnProperty.call(schema.shape, "_id")) {
		shape._id = createFieldCondition(z.instanceof(ObjectId), mode);
	}

	const recursiveFilter = z.lazy(() => filter);
	const filter: z.ZodTypeAny = z.object({
		...shape,
		$or: z.array(recursiveFilter).nonempty().optional(),
		$and: z.array(recursiveFilter).nonempty().optional(),
		$nor: z.array(recursiveFilter).nonempty().optional()
	}).strict();
	cache.set(schema, filter);
	return filter;
}
