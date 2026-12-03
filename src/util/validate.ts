import { ZodError, ZodObject, ZodRawShape } from "zod";
import type { ZodTypeAny, output } from "zod";
import { createFilterSchema, formatZodErrors, isAllowedOperator } from "./helper";
export { validateUpdate } from "../validation/update";

export function validateOrThrow<TSchema extends ZodTypeAny>(schema: TSchema, data: unknown): output<TSchema> {
	try {
		return schema.parse(data);
	} catch (err) {
		if (err instanceof ZodError) {
			const message = formatZodErrors(err.issues);
			throw new Error(message);
		}

		throw err;
	}
}

export function validateFilterOperators(filter: unknown): void {
	if (!filter || typeof filter !== "object") return;

	for (const [key, value] of Object.entries(filter)) {
		if (key.startsWith("$")) {
			if (!isAllowedOperator(key)) {
				throw new Error(`Invalid filter operator: ${key}`);
			}
		}

		if (typeof value === "object" && value !== null) {
			validateFilterOperators(value);
		}
	}
}

export function validateFilter<T extends ZodObject<ZodRawShape>>(filter: unknown, schema: T) {
	const filterSchema = createFilterSchema(schema);
	const parsed = filterSchema.safeParse(filter);
	if (!parsed.success) {
		throw new Error("Invalid filter: " + parsed.error.message);
	}
	return filter;
}

export async function validateFilterAsync<T extends ZodObject<ZodRawShape>>(filter: unknown, schema: T) {
	const parsed = await createFilterSchema(schema, "async").safeParseAsync(filter);
	if (!parsed.success) {
		throw new Error("Invalid filter: " + parsed.error.message);
	}
	return filter;
}
