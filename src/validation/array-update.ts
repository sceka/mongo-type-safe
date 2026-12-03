import type { ZodTypeAny } from "zod";

type ArrayOperator = "$push" | "$addToSet" | "$pullAll";

/** Parse element operands only; final array length and refinements require existing data. */
export function parseArrayUpdate(operator: ArrayOperator, path: string, value: unknown,
	element: ZodTypeAny | undefined): unknown {
	function fail(reason: string): never {
		throw new Error(`Invalid ${operator} update at "${path}": ${reason}`);
	}
	if (!element) fail("expected a non-nullable array field; tuples and union-valued arrays are not supported");
	const itemSchema = element;
	function parseItem(item: unknown): unknown {
		if (item === undefined) fail("undefined is not a stored array item");
		const parsed = itemSchema.safeParse(item);
		if (!parsed.success) fail(parsed.error.message);
		if (parsed.data === undefined) fail("schema produced undefined instead of an array item");
		return parsed.data;
	}
	function parseItems(items: unknown): unknown[] {
		if (!Array.isArray(items)) fail("expected an array of items");
		// Array.from visits sparse slots too, so missing items cannot bypass validation.
		return Array.from(items, parseItem);
	}
	if (operator === "$pullAll") return parseItems(value);
	if (value !== null && typeof value === "object" && !Array.isArray(value) &&
		Object.keys(value).some(key => key.startsWith("$"))) {
		const keys = Object.keys(value);
		if (keys.length !== 1 || keys[0] !== "$each") fail("only the $each modifier is supported");
		return { $each: parseItems((value as { $each: unknown }).$each) };
	}
	return parseItem(value);
}
